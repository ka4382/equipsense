"""Password and opaque session lifecycle. Only digests of bearer secrets enter SQLite."""

import hashlib
import logging
import os
import secrets
import smtplib
import ssl
import time
from email.message import EmailMessage
from threading import Lock
from typing import Annotated, Literal

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from email_validator import EmailNotValidError, validate_email
from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
)
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .store import Page, audit, connection, one, paginate

router = APIRouter(prefix="/api", tags=["Accounts"])
COOKIE = "equipsense_session"
hasher = PasswordHasher(time_cost=3, memory_cost=32768, parallelism=1)
dummy_hash = hasher.hash(secrets.token_urlsafe())
Role = Literal["admin", "engineer", "viewer", "demo"]
Name = Annotated[str, Field(min_length=1, max_length=80, pattern=r".*\S.*")]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class User(BaseModel):
    id: int
    email: str
    username: str
    name: str
    role: Role
    active: bool


class Session(BaseModel):
    user: User
    csrf: str


class Password(Input):
    password: str = Field(min_length=12, max_length=128)
    confirm_password: str = Field(max_length=128)

    @model_validator(mode="after")
    def verify_match(self):
        if self.password != self.confirm_password or not self.password.strip():
            raise ValueError("Enter matching, non-blank passwords")
        return self


class Email(Input):
    email: str = Field(max_length=254)

    @field_validator("email")
    @classmethod
    def normalize(cls, value):
        try:
            return validate_email(
                value.strip(),
                check_deliverability=False,
                test_environment=True,
                allow_smtputf8=False,
            ).normalized.lower()
        except EmailNotValidError as e:
            raise ValueError("Enter a valid email") from e


class Registration(Password, Email):
    username: str = Field(pattern=r"^[A-Za-z0-9_-]{3,40}$")
    name: Name


class Login(Input):
    identifier: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=128)
    remember: bool = False


class Change(Password):
    current_password: str = Field(max_length=128)


class Reset(Password):
    token: str = Field(min_length=1, max_length=128)


class Profile(Input):
    name: Name


class Access(Input):
    role: Literal["admin", "engineer", "viewer"] | None = None
    active: bool | None = None


class Limiter:
    """Bounded single-process window, suitable for the loopback server."""

    def __init__(self):
        self.lock = Lock()
        self.entries = {}

    def check(self, request, action, identity):
        now = time.monotonic()
        ip = request.client.host if request.client else "local"
        with self.lock:
            for key, maximum in [((action, ip), 60), ((action, ip, identity.lower()), 8)]:
                times = [t for t in self.entries.get(key, []) if now - t < 60]
                if len(times) >= maximum:
                    raise HTTPException(429, "Try again in a minute")
                self.entries[key] = times + [now]
            if len(self.entries) > 512:
                self.entries = {k: v for k, v in self.entries.items() if now - v[-1] < 60}


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def matches(stored, password):
    try:
        return hasher.verify(stored, password)
    except VerifyMismatchError:
        return False


def seed_accounts(config):
    if not config.demo:
        return
    with connection(config.db, True) as db:
        if db.execute("SELECT 1 FROM users LIMIT 1").fetchone():
            return
        config.private.mkdir(parents=True, exist_ok=True)
        file = config.private / "DEMO_CREDENTIALS.md"
        if file.exists():
            raise RuntimeError(
                "Existing credentials without a matching database. Use a new EQUIPSENSE_PRIVATE directory."
            )
        lines = [
            "# Local demonstration accounts",
            "",
            "Keep private. Initial passwords only.",
            "",
            "| Email | Password |",
            "|---|---|",
        ]
        for role, name in [
            ("admin", "Alex Morgan"),
            ("engineer", "Sam Rivera"),
            ("viewer", "Jordan Lee"),
            ("demo", "Demo visitor"),
        ]:
            secret = secrets.token_urlsafe(20)
            email = role + "@equipsense.test"
            db.execute(
                "INSERT INTO users(email,username,name,password_hash,role) VALUES (?,?,?,?,?)",
                (email, role, name, hasher.hash(secret), role),
            )
            if role != "demo":
                lines.append(f"| {email} | `{secret}` |")
        with file.open("x", encoding="utf-8") as stream:
            stream.write("\n".join(lines) + "\n")


def issue(db, row, response, config, remember, old):
    user = User.model_validate(dict(row))
    token, csrf = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    lifetime = 30 * 86400 if remember else 8 * 3600
    now = int(time.time())
    db.execute("DELETE FROM sessions WHERE expires<=? OR digest=?", (now, digest(old)))
    db.execute(
        "INSERT INTO sessions VALUES (?,?,?,?)", (digest(token), user.id, csrf, now + lifetime)
    )
    audit(db, user.username, "login")
    response.set_cookie(
        COOKIE,
        token,
        max_age=lifetime if remember else None,
        httponly=True,
        secure=config.secure,
        samesite="lax",
        path="/",
    )
    return Session(user=user, csrf=csrf)


def current(request: Request) -> Session:
    token = request.cookies.get(COOKIE, "")
    config = request.app.state.config
    with connection(config.db) as db:
        row = db.execute(
            """SELECT u.id,u.email,u.name,u.username,u.active,u.role,s.csrf
             FROM users u JOIN sessions s ON u.id=s.user_id
             WHERE s.digest=? AND s.expires>? AND u.active=1""",
            (digest(token), time.time()),
        ).fetchone()
    if not row or (row["role"] == "demo" and not config.demo):
        raise HTTPException(401, "Sign in to continue")
    if request.method not in ("GET", "HEAD", "OPTIONS") and not secrets.compare_digest(
        row["csrf"].encode(), request.headers.get("X-CSRF-Token", "").encode()
    ):
        raise HTTPException(403, "Invalid request token. Refresh the page.")
    return Session(user=User(**dict(row)), csrf=row["csrf"])


Signed = Annotated[Session, Depends(current)]


def allow(*roles):
    def require(session: Signed):
        if session.user.role not in roles:
            raise HTTPException(403, "Insufficient permissions")
        return session.user

    return require


Admin = Annotated[User, Depends(allow("admin"))]
Writer = Annotated[User, Depends(allow("admin", "engineer"))]
Member = Annotated[User, Depends(allow("admin", "engineer", "viewer"))]


def database(request: Request, session: Signed):
    if session.user.role == "demo":
        return request.app.state.tour
    return request.app.state.config.db


@router.post("/auth/register", status_code=201)
def register(data: Registration, request: Request) -> User:
    request.app.state.limiter.check(request, "register", data.email)
    hashed = hasher.hash(data.password)
    with connection(request.app.state.config.db, True) as db:
        if db.execute(
            "SELECT 1 FROM users WHERE username=? OR email=?", (data.username, data.email)
        ).fetchone():
            raise HTTPException(409, "Username or email is in use")
        uid = db.execute(
            "INSERT INTO users(username,email,name,password_hash,role) VALUES (?,?,?,?,'viewer')",
            (data.username, data.email, data.name.strip(), hashed),
        ).lastrowid
        audit(db, data.username, "registered")
        return User(**one(db, "SELECT * FROM users WHERE id=?", (uid,)))


@router.post("/auth/login")
def login(data: Login, request: Request, response: Response) -> Session:
    state = request.app.state
    identity = data.identifier.strip().lower()
    state.limiter.check(request, "login", identity)
    with connection(state.config.db) as db:
        row = db.execute(
            "SELECT * FROM users WHERE (email=? OR username=?) AND role!='demo'",
            (identity, identity),
        ).fetchone()
        if (
            not matches(row["password_hash"] if row else dummy_hash, data.password)
            or not row
            or not row["active"]
        ):
            raise HTTPException(401, "Invalid credentials")
        db.execute("BEGIN IMMEDIATE")
        valid = db.execute(
            "SELECT * FROM users WHERE id=? AND password_hash=? AND active=1",
            (row["id"], row["password_hash"]),
        ).fetchone()
        if not valid:
            raise HTTPException(401, "Invalid credentials")
        return issue(
            db, valid, response, state.config, data.remember, request.cookies.get(COOKIE, "")
        )


@router.post("/auth/demo")
def demo(request: Request, response: Response) -> Session:
    state = request.app.state
    if not state.config.demo:
        raise HTTPException(403, "Demo disabled")
    state.limiter.check(request, "demo", "tour")
    with connection(state.config.db, True) as db:
        row = one(db, "SELECT * FROM users WHERE role='demo'")
        return issue(db, row, response, state.config, False, request.cookies.get(COOKIE, ""))


@router.get("/auth/me")
def me(session: Signed) -> Session:
    return session


@router.post("/auth/logout")
def logout(request: Request, response: Response, session: Signed):
    with connection(request.app.state.config.db, True) as db:
        db.execute("DELETE FROM sessions WHERE digest=?", (digest(request.cookies[COOKIE]),))
        audit(db, session.user.username, "logout")
    response.delete_cookie(COOKIE, path="/")
    return {"ok": True}


@router.patch("/auth/profile")
def profile(data: Profile, user: Member, request: Request) -> User:
    with connection(request.app.state.config.db, True) as db:
        db.execute("UPDATE users SET name=? WHERE id=?", (data.name.strip(), user.id))
        audit(db, user.username, "profile updated")
        return user.model_copy(update={"name": data.name.strip()})


def replace_password(db, user, password):
    db.execute("UPDATE users SET password_hash=? WHERE id=?", (hasher.hash(password), user["id"]))
    db.execute("DELETE FROM sessions WHERE user_id=?", (user["id"],))
    db.execute("DELETE FROM resets WHERE user_id=?", (user["id"],))
    audit(db, user["username"], "password changed")
    return {"ok": True}


@router.post("/auth/change-password")
def change(data: Change, user: Member, request: Request):
    request.app.state.limiter.check(request, "change", user.username)
    with connection(request.app.state.config.db, True) as db:
        row = one(db, "SELECT * FROM users WHERE id=?", (user.id,))
        if not matches(row["password_hash"], data.current_password):
            raise HTTPException(400, "Incorrect current password")
        return replace_password(db, row, data.password)


def deliver(config, email):
    try:
        with connection(config.db, True) as db:
            row = db.execute(
                "SELECT id FROM users WHERE email=? AND active=1 AND role!='demo'", (email,)
            ).fetchone()
            if not row:
                return
            token = secrets.token_urlsafe(32)
            db.execute(
                "INSERT OR REPLACE INTO resets VALUES (?,?,?)",
                (digest(token), row["id"], int(time.time()) + 900),
            )
        link = f"{config.web}/reset-password#token={token}"
        if os.getenv("SMTP_HOST"):
            message = EmailMessage()
            message["Subject"] = "Reset your EquipSense password"
            message["From"] = os.environ["SMTP_FROM"]
            message["To"] = email
            message.set_content("Use this link within 15 minutes:\n" + link)
            with smtplib.SMTP(
                os.environ["SMTP_HOST"], int(os.getenv("SMTP_PORT", "587")), timeout=10
            ) as server:
                server.starttls(context=ssl.create_default_context())
                if os.getenv("SMTP_USER"):
                    server.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
                server.send_message(message)
        elif config.demo and not config.secure:
            outbox = config.private / "outbox"
            outbox.mkdir(parents=True, exist_ok=True)
            (outbox / f"{time.time_ns()}.txt").write_text(email + "\n" + link, encoding="utf-8")
        else:
            logging.error("Password reset delivery requires SMTP configuration")
    except (OSError, KeyError, ValueError, smtplib.SMTPException):
        logging.error("Password reset delivery failed")


@router.post("/auth/forgot-password")
def forgot(data: Email, request: Request, tasks: BackgroundTasks):
    request.app.state.limiter.check(request, "forgot", data.email)
    tasks.add_task(deliver, request.app.state.config, data.email)
    return {"message": "If an active account matches, a reset link will be sent."}


@router.post("/auth/reset-password")
def reset(data: Reset, request: Request):
    request.app.state.limiter.check(request, "reset", "token")
    with connection(request.app.state.config.db, True) as db:
        row = db.execute(
            """SELECT u.* FROM users u JOIN resets r ON u.id=r.user_id
            WHERE r.digest=? AND r.expires>? AND u.active=1""",
            (digest(data.token), time.time()),
        ).fetchone()
        if not row:
            raise HTTPException(400, "Invalid or expired reset link")
        return replace_password(db, row, data.password)


Limit = Annotated[int, Query(ge=1, le=500)]
Offset = Annotated[int, Query(ge=0)]


@router.get("/admin/users")
def users(request: Request, user: Admin, limit: Limit = 100, offset: Offset = 0) -> Page[User]:
    with connection(request.app.state.config.db) as db:
        return paginate(
            db,
            "SELECT id,email,username,name,role,active FROM users WHERE role!='demo' ORDER BY id",
            [],
            limit,
            offset,
        )


@router.patch("/admin/users/{uid}")
def modify_user(uid: int, data: Access, request: Request, user: Admin) -> User:
    if uid == user.id:
        raise HTTPException(409, "You cannot change your own access")
    with connection(request.app.state.config.db, True) as db:
        row = one(db, "SELECT * FROM users WHERE id=? AND role!='demo'", (uid,), "User")
        db.execute(
            "UPDATE users SET role=coalesce(?,role), active=coalesce(?,active) WHERE id=?",
            (data.role, data.active, uid),
        )
        db.execute("DELETE FROM sessions WHERE user_id=?", (uid,))
        db.execute("DELETE FROM resets WHERE user_id=?", (uid,))
        audit(
            db,
            user.username,
            "access changed",
            row["username"] + " " + data.model_dump_json(exclude_none=True),
        )
        return User(**one(db, "SELECT * FROM users WHERE id=?", (uid,)))


@router.get("/admin/audit-logs")
def logs(request: Request, user: Admin, limit: Limit = 100, offset: Offset = 0) -> Page[dict]:
    with connection(request.app.state.config.db) as db:
        return paginate(db, "SELECT * FROM audit ORDER BY id DESC", [], limit, offset)
