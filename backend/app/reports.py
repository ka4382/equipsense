"""Date-scoped operational queries shared by dashboards and exports."""

import csv
import io
from typing import Literal

from fastapi import APIRouter, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from .auth import Limit, Offset
from .fleet import Database, Prediction, Status, Window, decode
from .store import Page, connection, paginate, stamp, utc

router = APIRouter(prefix="/api", tags=["Analytics"])


class Summary(BaseModel):
    total: int
    recent: int
    normal: int
    review: int
    elevated: int
    open_orders: int
    overdue: int
    active_alerts: int
    updated_at: str


def group(filters, status):
    clause, params = filters.where(None, "id")
    if status:
        return f"SELECT id FROM equipment WHERE {clause} AND status=?", [*params, status]
    return f"SELECT id FROM equipment WHERE {clause} AND status!='archived'", params


@router.get("/dashboard/summary")
def summary(path: Database, filters: Window, status: Status | None = None) -> Summary:
    fleet, codes = group(filters, status)
    sensor, values = filters.where("recorded_at")
    orders, dates = filters.where("due_date")
    alerts, times = filters.where()
    with connection(path) as db:
        db.execute("BEGIN")
        counts = db.execute(
            f"""WITH selected AS ({fleet}), latest AS (
                 SELECT (SELECT r.id FROM readings r WHERE r.equipment_id=selected.id AND {sensor}
                 ORDER BY recorded_at DESC,id DESC LIMIT 1) rid FROM selected)
                 SELECT count(*) total, count(*) FILTER (WHERE r.recorded_at>=strftime('%Y-%m-%dT%H:%M:%S','now','-24 hours')) recent,
                 count(*) FILTER(WHERE risk='Normal') normal, count(*) FILTER(WHERE risk='Review') review,
                 count(*) FILTER(WHERE risk='Elevated') elevated FROM latest
                 LEFT JOIN readings r ON r.id=latest.rid LEFT JOIN predictions p ON p.reading_id=latest.rid""",
            [*codes, *values],
        ).fetchone()
        work = db.execute(
            f"""SELECT count(*) open_orders,count(*) FILTER (WHERE due_date<date('now')) overdue
            FROM orders WHERE equipment_id IN ({fleet}) AND {orders} AND status NOT IN ('Cancelled','Completed')""",
            [*codes, *dates],
        ).fetchone()
        active = db.execute(
            f"SELECT count(*) FROM alerts WHERE equipment_id IN ({fleet}) AND {alerts} AND acknowledged=0",
            [*codes, *times],
        ).fetchone()[0]
        return Summary(**dict(counts), **dict(work), active_alerts=active, updated_at=stamp())


@router.get("/dashboard/trends")
def trends(path: Database, filters: Window, status: Status | None = None) -> list[Prediction]:
    fleet, codes = group(filters, status)
    sensor, values = filters.where("recorded_at")
    with connection(path) as db:
        rows = db.execute(
            f"""SELECT * FROM observations WHERE equipment_id IN ({fleet}) AND {sensor}
                      ORDER BY recorded_at DESC,id DESC LIMIT 200""",
            [*codes, *values],
        ).fetchall()
        return [decode(dict(row)) for row in reversed(rows)]


Kind = Literal[
    "equipment", "readings", "predictions", "maintenance", "performance", "alerts", "model"
]
REPORTS = {
    "equipment": ("SELECT * FROM fleet", "commissioned_on", "id", "ORDER BY id"),
    "readings": (
        "SELECT * FROM readings",
        "recorded_at",
        "equipment_id",
        "ORDER BY recorded_at DESC,id DESC",
    ),
    "predictions": (
        "SELECT * FROM observations",
        "recorded_at",
        "equipment_id",
        "ORDER BY recorded_at DESC,id DESC",
    ),
    "maintenance": (
        "SELECT * FROM orders",
        "due_date",
        "equipment_id",
        "ORDER BY due_date DESC,id DESC",
    ),
    "alerts": (
        "SELECT * FROM alerts",
        "created_at",
        "equipment_id",
        "ORDER BY created_at DESC,id DESC",
    ),
    "performance": (
        """SELECT equipment_id,category,count(*) AS total,
 count(*) FILTER(WHERE status='Completed') AS completed,
 count(*) FILTER(WHERE substr(completed_at,1,10)<=due_date) AS on_time,
 count(*) FILTER(WHERE status='Cancelled') AS cancelled,
 count(*) FILTER(WHERE status NOT IN ('Completed','Cancelled') AND due_date<date('now')) AS overdue,
 round(avg((julianday(completed_at)-julianday(created_at))*24),2) AS mean_hours_to_close FROM orders""",
        "due_date",
        "equipment_id",
        "GROUP BY equipment_id,category ORDER BY equipment_id,category",
    ),
}


def query(kind, filters):
    select, field, key, order = REPORTS[kind]
    where, params = filters.where(field, key)
    return f"{select} WHERE {where} {order}", params


def benchmark(request):
    metrics = request.app.state.predictor.metrics
    # Flatten the held-out report so spreadsheet software can filter each value.
    values = {k: v for k, v in metrics["test"].items() if isinstance(v, (float, int))}
    (tn, fp), (fn, tp) = metrics["test"]["confusion_matrix"]
    return (
        {k: metrics[k] for k in ("model", "version", "threshold", "dataset_size")}
        | values
        | dict(tn=tn, fp=fp, fn=fn, tp=tp)
    )


@router.get("/reports/{kind}")
def report(
    kind: Kind,
    request: Request,
    path: Database,
    filters: Window,
    limit: Limit = 100,
    offset: Offset = 0,
) -> Page[dict]:
    if kind == "model":
        return {"total": 1, "items": [benchmark(request)] if offset == 0 else []}
    with connection(path) as db:
        return paginate(db, *query(kind, filters), limit, offset)


def safe_cell(value):
    if isinstance(value, str) and value.lstrip(" \t\r\n\v\f\ufeff").startswith(
        ("=", "+", "-", "@", "＝", "＋", "－", "＠")
    ):
        return "'" + value
    return value


def csv_stream(headers, rows):
    out = io.StringIO(newline="")
    writer = csv.writer(out, quoting=csv.QUOTE_ALL)
    writer.writerow(headers)
    yield "\ufeff" + out.getvalue()
    out.seek(0)
    out.truncate()
    for row in rows:
        writer.writerow([safe_cell(v) for v in row])
        if out.tell() >= 65536:
            yield out.getvalue()
            out.seek(0)
            out.truncate()
    yield out.getvalue()


@router.get("/reports/{kind}/export", response_class=StreamingResponse)
def export(kind: Kind, request: Request, path: Database, filters: Window):
    def generate():
        if kind == "model":
            row = benchmark(request)
            yield from csv_stream(row.keys(), [row.values()])
        else:
            with connection(path) as db:
                cursor = db.execute(*query(kind, filters))
                yield from csv_stream([d[0] for d in cursor.description], cursor)

    name = f"equipsense-{kind}-{utc().date().isoformat()}.csv"
    return StreamingResponse(
        generate(),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )
