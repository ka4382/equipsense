"""Inventory, typed sensor records and transactional inference."""

import csv
import io
import json
from datetime import date, timedelta
from pathlib import Path
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Request, UploadFile
from pydantic import (
    AwareDatetime,
    BaseModel,
    Field,
    ValidationError,
    field_validator,
    model_validator,
)

from ml.schema import BOUNDS

from .auth import Admin, Input, Limit, Offset, Writer, database
from .store import Page, audit, connection, one, paginate, stamp, utc

router = APIRouter(prefix="/api", tags=["Fleet"])
Database = Annotated[Path, Depends(database)]
Id = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,40}$")]
Label = Annotated[str, Field(min_length=1, max_length=120, pattern=r".*\S.*")]
Status = Literal["active", "offline", "archived"]


class Filters:
    def __init__(
        self,
        equipment_id: str | None = None,
        from_date: date | None = None,
        to_date: date | None = None,
    ):
        if from_date and to_date and from_date > to_date:
            raise HTTPException(422, "Invalid date range")
        self.equipment = equipment_id
        self.start = from_date
        self.end = to_date

    def where(self, field="created_at", key="equipment_id"):
        parts = ["1=1"]
        values = []
        if self.equipment:
            parts.append(key + "=?")
            values.append(self.equipment)
        if field and self.start:
            parts.append(field + ">=?")
            values.append(self.start.isoformat())
        if field and self.end:
            parts.append(field + "<=?")
            values.append(self.end.isoformat() + "T23:59:59.999999Z")
        return " AND ".join(parts), values


Window = Annotated[Filters, Depends()]


class Asset(Input):
    id: Id
    name: Label
    model: Label
    location: Label
    product_type: Literal["L", "M", "H"]
    commissioned_on: date
    last_inspection: date | None = None
    interval_days: int = Field(ge=1, le=3650)
    notes: str = Field(default="", max_length=2000)
    status: Literal["active", "offline"] = "active"

    @model_validator(mode="after")
    def timeline(self):
        if self.id.lower() == "new":
            raise ValueError("Choose a different equipment ID. 'new' is reserved for registration.")
        if self.commissioned_on > utc().date() or (
            self.last_inspection
            and not self.commissioned_on <= self.last_inspection <= utc().date()
        ):
            raise ValueError("Use past or current dates with inspection on or after commissioning")
        return self


class Equipment(BaseModel):
    id: str
    name: str
    model: str
    location: str
    product_type: str
    commissioned_on: date
    last_inspection: date | None
    interval_days: int
    notes: str
    status: Status
    risk: str
    score: float | None
    last_reading: str | None
    next_due: date


class Reading(Input):
    equipment_id: Id
    air_temp: float = Field(ge=250, le=350)
    process_temp: float = Field(ge=250, le=400)
    rpm: float = Field(ge=1, le=5000)
    torque: float = Field(ge=0, le=150)
    tool_wear: float = Field(ge=0, le=500)
    recorded_at: AwareDatetime | None = None

    @field_validator(*BOUNDS, mode="before")
    @classmethod
    def reject_bool(cls, value):
        if isinstance(value, bool):
            raise ValueError("Expected a measurement")
        return value

    @field_validator("recorded_at")
    @classmethod
    def valid_time(cls, value):
        if value and value > utc() + timedelta(minutes=1):
            raise ValueError("Use a timestamp no later than the current time")
        return value


class Prediction(Reading):
    id: int
    reading_id: int
    product_type: str
    source: str
    score: float
    risk: str
    failure: bool
    model: str
    version: str
    threshold: float
    created_at: str
    contributors: list[str]


class Thresholds(Input):
    review_threshold: float
    alert_threshold: float

    @model_validator(mode="after")
    def validate_order(self):
        if not 0 < self.review_threshold < self.alert_threshold < 1:
            raise ValueError("Use 0 < review < alert < 1")
        return self


def asset(db, code, active=False):
    row = one(db, "SELECT * FROM fleet WHERE id=?", (code,), "Equipment")
    if active and row["status"] != "active":
        raise HTTPException(409, "Equipment must be active")
    return row


def schedule(db, item):
    db.execute(
        """UPDATE suggestions SET pending=0 WHERE equipment_id=? AND category='Preventive'
        AND description='Scheduled interval review' AND prediction_id IS NULL
        AND (due_date<>? OR ?<>'active')""",
        (item["id"], item["next_due"], item["status"]),
    )
    if item["status"] == "active" and date.fromisoformat(
        item["next_due"]
    ) <= utc().date() + timedelta(days=14):
        suggest(db, item["id"], "Preventive", "Scheduled interval review", item["next_due"])


def suggest(db, code, category, description, due, prediction=None):
    if db.execute(
        "SELECT 1 FROM orders WHERE equipment_id=? AND category=? AND status NOT IN ('Completed','Cancelled')",
        (code, category),
    ).fetchone():
        return
    db.execute(
        """INSERT OR IGNORE INTO suggestions(equipment_id,category,description,due_date,created_at,prediction_id)
                VALUES (?,?,?,?,?,?)""",
        (code, category, description, due, stamp(), prediction),
    )


def insert_asset(db, data):
    db.execute(
        """INSERT INTO equipment VALUES
        (:id,:name,:model,:location,:product_type,:commissioned_on,:last_inspection,:interval_days,:notes,:status)""",
        data.model_dump(mode="json"),
    )
    item = asset(db, data.id)
    schedule(db, item)
    return item


@router.get("/equipment")
def inventory(
    path: Database,
    q: str = "",
    status: Status | None = None,
    sort: Literal["id", "name", "location", "status"] = "id",
    direction: Literal["asc", "desc"] = "asc",
    limit: Limit = 100,
    offset: Offset = 0,
) -> Page[Equipment]:
    with connection(path) as db:
        return paginate(
            db,
            f"""SELECT * FROM fleet WHERE (? IS NULL OR status=?)
          AND instr(lower(id||' '||name||' '||location||' '||model),lower(?)) ORDER BY {sort} {direction},id""",
            [status, status, q.strip()],
            limit,
            offset,
        )


@router.post("/equipment", status_code=201)
def create(data: Asset, user: Admin, path: Database) -> Equipment:
    with connection(path, True) as db:
        audit(db, user.username, "equipment registered", data.id)
        return insert_asset(db, data)


@router.get("/equipment/{code}")
def detail(code: str, path: Database) -> Equipment:
    with connection(path) as db:
        return asset(db, code)


@router.put("/equipment/{code}")
def edit(code: str, data: Asset, user: Admin, path: Database) -> Equipment:
    with connection(path, True) as db:
        old = asset(db, code)
        if data.id != old["id"] or old["status"] == "archived":
            raise HTTPException(409, "Archived equipment and equipment IDs cannot be changed")
        db.execute(
            """UPDATE equipment SET name=:name, model=:model, location=:location, product_type=:product_type,
                    commissioned_on=:commissioned_on,last_inspection=:last_inspection,interval_days=:interval_days,
                    notes=:notes,status=:status WHERE id=:id""",
            data.model_dump(mode="json"),
        )
        item = asset(db, code)
        schedule(db, item)
        audit(db, user.username, "equipment edited", code)
        return item


@router.patch("/equipment/{code}/archive")
def archive(code: str, user: Admin, path: Database) -> Equipment:
    with connection(path, True) as db:
        item = asset(db, code)
        if db.execute(
            "SELECT 1 FROM orders WHERE equipment_id=? AND status NOT IN ('Completed','Cancelled')",
            (item["id"],),
        ).fetchone():
            raise HTTPException(409, "Resolve active work orders before archiving")
        db.execute("UPDATE equipment SET status='archived' WHERE id=?", (code,))
        db.execute("UPDATE suggestions SET pending=0 WHERE equipment_id=?", (item["id"],))
        audit(db, user.username, "equipment archived", code)
        return asset(db, code)


def save(db, predictor, readings, source, *, seed=False):
    items = {code: asset(db, code, True) for code in {r.equipment_id for r in readings}}
    rows = []
    for r in readings:
        item = items[r.equipment_id]
        if r.recorded_at and stamp(r.recorded_at)[:10] < item["commissioned_on"]:
            raise HTTPException(422, "Reading predates commissioning")
        rows.append({"product_type": item["product_type"], **{k: getattr(r, k) for k in BOUNDS}})
    metadata = predictor.metadata
    review, alert = db.execute("SELECT review_threshold,alert_threshold FROM settings").fetchone()
    ids = []
    for r, row, (score, contributors) in zip(readings, rows, predictor.explain(rows), strict=True):
        code = items[r.equipment_id]["id"]
        observed = stamp(r.recorded_at)
        created = observed if seed else stamp()
        rid = db.execute(
            """INSERT INTO readings(equipment_id,recorded_at,source,product_type,air_temp,process_temp,rpm,torque,tool_wear)
                       VALUES (?,?,?,?,?,?,?,?,?)""",
            (
                code,
                observed,
                source,
                row["product_type"],
                r.air_temp,
                r.process_temp,
                r.rpm,
                r.torque,
                r.tool_wear,
            ),
        ).lastrowid
        risk = "Elevated" if score >= alert else "Review" if score >= review else "Normal"
        pid = db.execute(
            """INSERT INTO predictions(reading_id,created_at,model,version,score,threshold,risk,failure,contributors)
              VALUES (?,?,?,?,?,?,?,?,?)""",
            (
                rid,
                created,
                metadata["model"],
                metadata["version"],
                float(score),
                metadata["threshold"],
                risk,
                int(score >= metadata["threshold"]),
                json.dumps(contributors),
            ),
        ).lastrowid
        ids.append(pid)
        if score >= alert:
            db.execute(
                """INSERT INTO alerts(equipment_id,prediction_id,message,risk,created_at)
                 VALUES (?,?,?,?,?)""",
                (code, pid, "Risk score reached the configured alert threshold", risk, created),
            )
            suggest(
                db,
                code,
                "Inspection",
                "Review elevated machine failure score",
                utc().date().isoformat(),
                pid,
            )
    return ids


def decode(row):
    row["contributors"] = json.loads(row["contributors"])
    row["failure"] = bool(row["failure"])
    return row


@router.get("/predictions/{pid}")
def prediction(pid: int, path: Database) -> Prediction:
    with connection(path) as db:
        return decode(one(db, "SELECT * FROM observations WHERE id=?", (pid,), "Prediction"))


@router.post("/predictions", status_code=201)
@router.post("/readings", status_code=201)
def submit(data: Reading, user: Writer, path: Database, request: Request) -> Prediction:
    with connection(path, True) as db:
        pid = save(db, request.app.state.predictor, [data], "manual")[0]
        audit(db, user.username, "reading submitted", data.equipment_id)
        return decode(one(db, "SELECT * FROM observations WHERE id=?", (pid,)))


@router.get("/predictions")
@router.get("/readings")
def observations(
    path: Database, filters: Window, limit: Limit = 100, offset: Offset = 0
) -> Page[Prediction]:
    where, values = filters.where("recorded_at")
    with connection(path) as db:
        result = paginate(
            db,
            f"SELECT * FROM observations WHERE {where} ORDER BY recorded_at DESC,id DESC",
            values,
            limit,
            offset,
        )
        result["items"] = [decode(row) for row in result["items"]]
        return result


def parse_csv(content):
    if len(content) > 512_000:
        raise HTTPException(413, "Limit the file to 512 KB")
    try:
        reader = csv.DictReader(io.StringIO(content.decode("utf-8-sig"), newline=""), strict=True)
        fields = reader.fieldnames or []
        required = {"equipment_id", *BOUNDS}
        if len(fields) != len(set(fields)) or set(fields) not in (
            required,
            required | {"recorded_at"},
        ):
            raise HTTPException(
                422,
                "Expected equipment_id,air_temp,process_temp,rpm,torque,tool_wear and optional recorded_at",
            )
        rows = []
        for i, row in enumerate(reader, 2):
            if len(rows) >= 500:
                raise HTTPException(422, "Maximum 500 rows")
            if row.get("recorded_at") == "":
                row.pop("recorded_at")
            try:
                rows.append(Reading.model_validate(row))
            except ValidationError as e:
                raise HTTPException(422, f"Row {i}: invalid {e.errors()[0]['loc'][0]}") from e
        if not rows:
            raise HTTPException(422, "Include at least one measurement")
        return rows
    except (UnicodeError, csv.Error) as e:
        raise HTTPException(422, "Expected a UTF-8 CSV file") from e


@router.post("/readings/import")
def upload(file: UploadFile, user: Writer, path: Database, request: Request):
    rows = parse_csv(file.file.read(512_001))
    with connection(path, True) as db:
        save(db, request.app.state.predictor, rows, "csv")
        audit(db, user.username, "CSV imported", str(len(rows)))
    return {"imported": len(rows)}


@router.get("/settings")
def settings(request: Request, path: Database):
    with connection(path) as db:
        return {
            **one(db, "SELECT review_threshold,alert_threshold FROM settings"),
            "threshold": request.app.state.predictor.metadata["threshold"],
        }


@router.put("/settings")
def update_thresholds(data: Thresholds, request: Request, user: Admin, path: Database):
    with connection(path, True) as db:
        db.execute(
            "UPDATE settings SET review_threshold=?,alert_threshold=?",
            (data.review_threshold, data.alert_threshold),
        )
        audit(db, user.username, "risk thresholds changed", data.model_dump_json())
    return settings(request, path)
