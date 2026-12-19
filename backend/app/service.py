"""Human-approved maintenance workflow and evidence-based diagnostic checks."""

import json
from datetime import date
from typing import Literal

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from .auth import Input, Limit, Offset, Writer
from .fleet import Database, Id, Label, Window, asset, schedule, suggest
from .store import Page, audit, connection, one, paginate, stamp, utc

router = APIRouter(prefix="/api", tags=["Maintenance"])
Category = Literal["Preventive", "Corrective", "Inspection", "Repair", "Overhaul"]
Priority = Literal["Low", "Medium", "High", "Critical"]
Status = Literal["Open", "Scheduled", "In Progress", "Completed", "Cancelled"]
NEXT = {"Open": "Scheduled", "Scheduled": "In Progress", "In Progress": "Completed"}
ACTIVE = "status NOT IN ('Completed','Cancelled')"


class CreateOrder(Input):
    equipment_id: Id
    category: Category
    description: str = Field(min_length=1, max_length=600, pattern=r".*\S.*")
    priority: Priority
    due_date: date
    technician: Label
    notes: str = Field(default="", max_length=2000)
    prediction_id: int | None = None
    suggestion_id: int | None = None


class ChangeStatus(Input):
    status: Status
    reason: str | None = Field(default=None, max_length=500)


class Order(CreateOrder):
    id: int
    status: Status
    created_at: str
    completed_at: str | None
    cancel_reason: str | None


class Event(BaseModel):
    status: Status
    created_at: str
    notes: str


class History(Order):
    events: list[Event]


class Suggestion(BaseModel):
    id: int
    equipment_id: str
    category: Category
    description: str
    created_at: str
    prediction_id: int | None
    due_date: date


def order_detail(db, oid):
    row = one(db, "SELECT * FROM orders WHERE id=?", (oid,), "Work order")
    row["events"] = [
        dict(e)
        for e in db.execute(
            "SELECT status,created_at,notes FROM events WHERE order_id=? ORDER BY id", (oid,)
        )
    ]
    return row


def create_order(db, data, created=None):
    item = asset(db, data.equipment_id)
    code = item["id"]
    if item["status"] == "archived":
        raise HTTPException(409, "Archived equipment cannot receive work")
    if data.due_date.isoformat() < item["commissioned_on"]:
        raise HTTPException(422, "Due date predates commissioning")
    prediction = data.prediction_id
    if data.suggestion_id is not None:
        suggestion = one(
            db, "SELECT * FROM suggestions WHERE id=?", (data.suggestion_id,), "Suggestion"
        )
        if not suggestion["pending"] or (suggestion["equipment_id"], suggestion["category"]) != (
            code,
            data.category,
        ):
            raise HTTPException(409, "Suggestion is unavailable or does not match the order")
        if prediction is not None and prediction != suggestion["prediction_id"]:
            raise HTTPException(409, "Prediction differs from suggestion")
        prediction = suggestion["prediction_id"]
    if prediction is not None:
        one(
            db,
            "SELECT id FROM observations WHERE id=? AND equipment_id=?",
            (prediction, code),
            "Matching prediction",
        )
        if db.execute(
            f"SELECT 1 FROM orders WHERE equipment_id=? AND category=? AND prediction_id IS NOT NULL AND {ACTIVE}",
            (code, data.category),
        ).fetchone():
            raise HTTPException(409, "An open order already covers this alert category")
    created = created or stamp()
    fields = data.model_dump(mode="json")
    fields.update(
        equipment_id=code,
        prediction_id=prediction,
        description=" ".join(data.description.split()),
        created_at=created,
    )
    oid = db.execute(
        """INSERT INTO orders(equipment_id,category,description,priority,due_date,technician,notes,prediction_id,suggestion_id,created_at)
        VALUES (:equipment_id,:category,:description,:priority,:due_date,:technician,:notes,:prediction_id,:suggestion_id,:created_at)""",
        fields,
    ).lastrowid
    db.execute(
        "INSERT INTO events(order_id,status,created_at,notes) VALUES (?,'Open',?,?)",
        (oid, created, data.notes),
    )
    db.execute(
        "UPDATE suggestions SET pending=0 WHERE equipment_id=? AND category=?",
        (code, data.category),
    )
    return oid


@router.post("/maintenance", status_code=201)
def add_order(data: CreateOrder, path: Database, user: Writer) -> History:
    with connection(path, True) as db:
        oid = create_order(db, data)
        audit(db, user.username, "work order opened", str(oid))
        return order_detail(db, oid)


@router.get("/maintenance")
def orders(
    path: Database,
    filters: Window,
    status: Status | None = None,
    priority: Priority | None = None,
    limit: Limit = 100,
    offset: Offset = 0,
) -> Page[Order]:
    where, values = filters.where("due_date")
    with connection(path) as db:
        return paginate(
            db,
            f"""SELECT * FROM orders WHERE {where} AND (? IS NULL OR status=?)
                  AND (? IS NULL OR priority=?) ORDER BY id DESC""",
            [*values, status, status, priority, priority],
            limit,
            offset,
        )


@router.get("/maintenance/{oid}")
def get_order(oid: int, path: Database) -> History:
    with connection(path) as db:
        return order_detail(db, oid)


def transition(db, oid, data, when=None):
    row = one(db, "SELECT * FROM orders WHERE id=?", (oid,), "Work order")
    target = data.status
    reason = (data.reason or "").strip()
    if row["status"] not in NEXT or target not in (NEXT[row["status"]], "Cancelled"):
        raise HTTPException(409, "Invalid transition. Refresh to see current work order status.")
    if target == "Cancelled" and not reason:
        raise HTTPException(422, "Cancellation requires a reason")
    now = when or stamp()
    db.execute(
        "UPDATE orders SET status=?,completed_at=?,cancel_reason=? WHERE id=?",
        (
            target,
            now if target == "Completed" else None,
            reason if target == "Cancelled" else None,
            oid,
        ),
    )
    db.execute(
        "INSERT INTO events(order_id,status,created_at,notes) VALUES (?,?,?,?)",
        (oid, target, now, reason),
    )
    if target in ("Completed", "Cancelled"):
        schedule(db, asset(db, row["equipment_id"]))


@router.patch("/maintenance/{oid}")
def change_status(oid: int, data: ChangeStatus, user: Writer, path: Database) -> History:
    with connection(path, True) as db:
        transition(db, oid, data)
        audit(db, user.username, "work order " + data.status, str(oid))
        return order_detail(db, oid)


@router.get("/suggestions")
def suggestions(
    path: Database, filters: Window, limit: Limit = 100, offset: Offset = 0
) -> Page[Suggestion]:
    where, values = filters.where("due_date")
    with connection(path) as db:
        return paginate(
            db,
            f"SELECT * FROM suggestions WHERE pending=1 AND {where} ORDER BY due_date,id",
            values,
            limit,
            offset,
        )


class Acknowledge(Input):
    acknowledged: Literal[True]


class Alert(BaseModel):
    id: int
    equipment_id: str
    prediction_id: int
    message: str
    risk: str
    acknowledged: bool
    created_at: str


@router.get("/alerts")
def alerts(
    path: Database,
    filters: Window,
    acknowledged: bool | None = None,
    limit: Limit = 100,
    offset: Offset = 0,
) -> Page[Alert]:
    where, values = filters.where()
    with connection(path) as db:
        return paginate(
            db,
            f"SELECT * FROM alerts WHERE {where} AND (? IS NULL OR acknowledged=?) ORDER BY id DESC",
            [*values, acknowledged, acknowledged],
            limit,
            offset,
        )


@router.patch("/alerts/{aid}")
def acknowledge(aid: int, data: Acknowledge, path: Database, user: Writer) -> Alert:
    with connection(path, True) as db:
        db.execute("UPDATE alerts SET acknowledged=1 WHERE id=?", (aid,))
        audit(db, user.username, "alert acknowledged", str(aid))
        return one(db, "SELECT * FROM alerts WHERE id=?", (aid,), "Alert")


class DiagnosticInput(Input):
    equipment_id: Id


class Finding(BaseModel):
    rule: str
    condition: str
    evidence: str
    factor: str
    verification: str
    category: Category
    escalation: str


class Diagnostic(BaseModel):
    id: int
    equipment_id: str
    created_at: str
    findings: list[Finding]


# Educational review thresholds, independent of the fitted classifier.
def diagnose(row):
    results = []

    def flag(rule, condition, evidence, factor, verification, category="Inspection"):
        results.append(
            Finding(
                rule=rule,
                condition=condition,
                evidence=evidence,
                factor=factor,
                verification=verification,
                category=category,
                escalation="Request a qualified review if the condition persists. Simulation only.",
            ).model_dump()
        )

    if not row:
        flag(
            "missing",
            "No readings available",
            "No stored sensor samples",
            "An incomplete import or offline source",
            "Check equipment ID, source and timestamps.",
        )
        return results
    air, process, rpm, torque, wear = [
        row[key] for key in ("air_temp", "process_temp", "rpm", "torque", "tool_wear")
    ]
    if process >= 313 or air >= 304:
        flag(
            "temperature",
            "Process ≥313 K or air ≥304 K",
            f"Process {process:g} K, air {air:g} K",
            "Environmental variation or sensor drift",
            "Compare the recent temperature trend and sensor units.",
        )
    if wear >= 200:
        flag(
            "wear",
            "Tool wear ≥200 min",
            f"{wear:g} min",
            "Accumulated tool use",
            "Review service records and the wear counter.",
            "Preventive",
        )
    if not 15 <= torque <= 60:
        flag(
            "torque",
            "Torque outside 15–60 Nm",
            f"{torque:g} Nm",
            "Load variation",
            "Check the load profile against comparable samples.",
        )
    if not 1250 <= rpm <= 2400:
        flag(
            "speed",
            "Speed outside 1250–2400 rpm",
            f"{rpm:g} rpm",
            "A different operating mode",
            "Review operating mode and timestamp alignment.",
        )
    if process < air:
        flag(
            "conflict",
            "Process below air temperature",
            f"{process:g} K < {air:g} K",
            "Reversed channels or mismatched units",
            "Review field mapping and compare timestamps.",
        )
    if len(results) > 1:
        flag(
            "multiple",
            "Several rules matched",
            ", ".join(r["rule"] for r in results),
            "A shared change in operating conditions or bad data",
            "Review all flagged channels together with the inspection history.",
        )
    if not results:
        flag(
            "reference",
            "No review rules triggered",
            f"Latest sample at {row['recorded_at']}",
            "No departure from the example ranges",
            "Continue the normal review schedule. The model score is evaluated independently.",
            "Preventive",
        )
    return results


@router.post("/troubleshooting", status_code=201)
def inspect(data: DiagnosticInput, path: Database, user: Writer) -> Diagnostic:
    with connection(path, True) as db:
        code = asset(db, data.equipment_id)["id"]
        row = db.execute(
            "SELECT * FROM readings WHERE equipment_id=? ORDER BY recorded_at DESC,id DESC LIMIT 1",
            (code,),
        ).fetchone()
        findings = diagnose(row)
        created = stamp()
        did = db.execute(
            "INSERT INTO diagnostics(equipment_id,created_at,findings) VALUES (?,?,?)",
            (code, created, json.dumps(findings)),
        ).lastrowid
        audit(db, user.username, "diagnostic run", code)
        return Diagnostic(id=did, equipment_id=code, created_at=created, findings=findings)


@router.get("/troubleshooting/history")
def history(
    path: Database, filters: Window, limit: Limit = 100, offset: Offset = 0
) -> Page[Diagnostic]:
    where, values = filters.where()
    with connection(path) as db:
        result = paginate(
            db, f"SELECT * FROM diagnostics WHERE {where} ORDER BY id DESC", values, limit, offset
        )
        for row in result["items"]:
            row["findings"] = json.loads(row["findings"])
        return result


@router.post("/troubleshooting/{did}/suggest")
def recommend(did: int, path: Database, user: Writer) -> Suggestion:
    with connection(path, True) as db:
        row = one(db, "SELECT * FROM diagnostics WHERE id=?", (did,), "Diagnostic")
        code = row["equipment_id"]
        if asset(db, code)["status"] == "archived":
            raise HTTPException(409, "Equipment archived")
        first = json.loads(row["findings"])[0]
        category = first["category"]
        suggest(
            db,
            code,
            category,
            first["condition"] + " — " + first["verification"],
            utc().date().isoformat(),
        )
        result = db.execute(
            "SELECT * FROM suggestions WHERE equipment_id=? AND category=? AND pending=1",
            (code, category),
        ).fetchone()
        if not result:
            raise HTTPException(409, "Active work already covers this category")
        audit(db, user.username, "diagnostic suggestion", str(did))
        return dict(result)
