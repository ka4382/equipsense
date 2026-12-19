import secrets

import pytest
from fastapi.testclient import TestClient

from backend.app.main import create_app
from backend.app.store import connection


def test_health_schema_and_anonymous_access(client):
    assert client.get("/health").json()["status"] == "ok"
    assert "/api/predictions" in client.get("/openapi.json").json()["paths"]
    for url in [
        "equipment",
        "predictions",
        "maintenance",
        "dashboard/trends",
        "reports/equipment/export",
        "auth/me",
    ]:
        assert client.get("/api/" + url).status_code == 401


def test_registration_does_not_accept_role_or_echo_password(client, registration, config):
    url = "/api/auth/register"
    invalid = client.post(url, json={**registration, "role": "admin"})
    assert invalid.status_code == 422 and registration["password"] not in invalid.text
    response = client.post(url, json=registration)
    assert response.status_code == 201 and response.json()["role"] == "viewer"
    assert "password" not in response.text
    for change in [
        {"username": "Other", "email": registration["email"].upper()},
        {"email": "new@equipsense.test"},
    ]:
        assert client.post(url, json={**registration, **change}).status_code == 409
    with connection(config.db) as db:
        hashed = db.execute(
            "SELECT password_hash FROM users WHERE username=?", (registration["username"],)
        ).fetchone()[0]
    assert hashed.startswith("$argon2id$") and registration["password"] not in hashed


def test_remember_csrf_logout_and_origin(client, login):
    login(remember=True)
    assert next(iter(client.cookies.jar)).expires
    client.headers.pop("X-CSRF-Token")
    assert client.post("/api/auth/logout").status_code == 403
    token = client.get("/api/auth/me").json()["csrf"]
    client.headers["X-CSRF-Token"] = token
    assert (
        client.post("/api/auth/logout", headers={"origin": "https://elsewhere.example"}).status_code
        == 403
    )
    assert client.post("/api/auth/logout").is_success
    assert client.get("/api/auth/me").status_code == 401


def test_password_rotation_revokes_all_sessions(client, login, registration):
    previous = login("engineer")
    second = TestClient(client.app)
    second.cookies.update(client.cookies)
    values = {k: registration[k] for k in ("password", "confirm_password")}
    assert (
        client.post(
            "/api/auth/change-password", json={**values, "current_password": "wrong"}
        ).status_code
        == 400
    )
    assert client.post(
        "/api/auth/change-password", json={**values, "current_password": previous}
    ).is_success
    assert second.get("/api/auth/me").status_code == 401
    assert client.get("/api/auth/me").status_code == 401
    assert (
        client.post(
            "/api/auth/login", json={"identifier": "engineer", "password": previous}
        ).status_code
        == 401
    )


def test_local_reset_is_generic_single_use_and_expiring(client, login, config, registration):
    login("viewer")
    forgot = "/api/auth/forgot-password"
    reset = "/api/auth/reset-password"
    missing = client.post(forgot, json={"email": "unknown@equipsense.test"})
    known = client.post(forgot, json={"email": "viewer@equipsense.test"})
    assert missing.status_code == known.status_code == 200 and missing.json() == known.json()

    def latest():
        return sorted((config.private / "outbox").glob("*.txt"))[-1].read_text().split("#token=")[1]

    password = registration["password"]
    values = dict(token=latest(), password=password, confirm_password=password)
    with connection(config.db) as db:
        db.execute("UPDATE resets SET expires=0")
    assert client.post(reset, json=values).status_code == 400
    client.post(forgot, json={"email": "viewer@equipsense.test"})
    values["token"] = latest()
    assert client.post(reset, json=values).is_success
    assert client.post(reset, json=values).status_code == 400
    assert client.get("/api/auth/me").status_code == 401
    assert client.post(
        "/api/auth/login", json={"identifier": "viewer@equipsense.test", "password": password}
    ).is_success


def test_expired_session(client, login, config):
    login()
    with connection(config.db) as db:
        db.execute("UPDATE sessions SET expires=0")
    assert client.get("/api/auth/me").status_code == 401


def test_login_throttle_and_uniform_errors(client):
    def attempt(name):
        return client.post(
            "/api/auth/login", json={"identifier": name, "password": secrets.token_urlsafe()}
        )

    assert attempt("missing").json() == attempt("admin").json()
    for _ in range(7):
        assert attempt("ADMIN").status_code == 401
    assert attempt("admin").status_code == 429


def test_admin_access_and_deactivation(client, login):
    password = login("viewer")
    viewer = TestClient(client.app)
    viewer.cookies.update(client.cookies)
    login()
    users = client.get("/api/admin/users").json()["items"]
    assert all("password_hash" not in u and u["role"] != "demo" for u in users)
    ids = {u["role"]: u["id"] for u in users}
    assert (
        client.patch(f"/api/admin/users/{ids['admin']}", json={"active": False}).status_code == 409
    )
    url = f"/api/admin/users/{ids['viewer']}"
    assert client.patch(url, json={"role": "engineer"}).json()["role"] == "engineer"
    assert viewer.get("/api/auth/me").status_code == 401
    assert client.patch(url, json={"active": False}).is_success
    assert (
        client.post(
            "/api/auth/login", json={"identifier": "viewer", "password": password}
        ).status_code
        == 401
    )
    logs = client.get("/api/admin/audit-logs").json()
    assert any(entry["action"] == "access changed" for entry in logs["items"])


@pytest.mark.parametrize("role", ["viewer", "engineer"])
def test_authorization(client, login, asset, reading, work, role):
    login(role)
    for url in ["/api/admin/users", "/api/admin/audit-logs"]:
        assert client.get(url).status_code == 403
    assert client.post("/api/equipment", json=asset).status_code == 403
    assert (
        client.put(
            "/api/settings", json={"review_threshold": 0.2, "alert_threshold": 0.5}
        ).status_code
        == 403
    )
    assert client.get("/api/reports/readings").is_success
    if role == "viewer":
        for route, body in [
            ("predictions", reading),
            ("maintenance", work),
            ("simulation", {"action": "stop"}),
            ("troubleshooting", {"equipment_id": "PMP-102"}),
        ]:
            assert client.post("/api/" + route, json=body).status_code == 403
        assert client.patch("/api/alerts/1", json={"acknowledged": True}).status_code == 403


def test_tour_isolation_and_restart(admin, asset, config):
    assert admin.post("/api/equipment", json=asset).is_success
    resp = admin.post("/api/auth/demo")
    admin.headers["X-CSRF-Token"] = resp.json()["csrf"]
    assert admin.get("/api/equipment/" + asset["id"]).status_code == 404
    assert admin.patch("/api/auth/profile", json={"name": "Visitor"}).status_code == 403
    assert admin.get("/api/reports/equipment/export").text.find(asset["id"]) < 0
    with TestClient(create_app(config, admin.app.state.predictor)) as reboot:
        assert reboot.post("/api/auth/demo").is_success
        assert reboot.get("/api/equipment").json()["total"] == 12
