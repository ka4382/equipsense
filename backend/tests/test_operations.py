import csv
import io
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest
from fastapi.testclient import TestClient

from backend.app.main import create_app
from backend.app.service import diagnose
from backend.app.simulation import sample
from backend.app.store import connection, utc


def test_inventory_validation_paging_and_archive(admin, asset, reading):
    url = "/api/equipment"
    assert admin.post(url, json={**asset, "id": "NEW"}).status_code == 422
    assert admin.post(url, json={**asset, "last_inspection": "2020-01-01"}).status_code == 422
    created = admin.post(url, json=asset)
    assert created.status_code == 201 and created.json()["risk"] == "Unrated"
    assert admin.post(url, json={**asset, "id": asset["id"].lower()}).status_code == 409
    assert admin.get(url, params={"q": asset["name"]}).json()["total"] == 1
    assert admin.get(url, params={"limit": 1, "offset": 1}).json()["total"] == 13
    assert admin.get(url, params={"sort": "bad"}).status_code == 422
    url += "/" + asset["id"]
    assert admin.put(url, json={**asset, "name": "Updated"}).json()["name"] == "Updated"
    assert admin.patch(url + "/archive").json()["status"] == "archived"
    assert (
        admin.post("/api/readings", json={**reading, "equipment_id": asset["id"]}).status_code
        == 409
    )
    assert admin.patch("/api/equipment/PMP-102/archive").status_code == 409


@pytest.mark.parametrize(
    "field,value",
    [
        ("rpm", 0),
        ("rpm", True),
        ("air_temp", 25),
        ("torque", None),
        ("tool_wear", "NaN"),
        ("process_temp", 410),
        ("recorded_at", "2024-03-04T10:00:00"),
        ("HDF", 1),
    ],
)
def test_invalid_sensor_data(engineer, reading, field, value):
    assert engineer.post("/api/readings", json={**reading, field: value}).status_code == 422


def test_scoring_and_custom_bands(admin, reading, config):
    assert (
        admin.put(
            "/api/settings", json={"review_threshold": 0.5, "alert_threshold": 0.4}
        ).status_code
        == 422
    )
    assert admin.put(
        "/api/settings", json={"review_threshold": 0.2, "alert_threshold": 0.9}
    ).is_success
    result = admin.post("/api/predictions", json=reading).json()
    assert (
        result["score"] == pytest.approx(0.7) and result["failure"] and result["risk"] == "Review"
    )
    assert admin.get("/api/predictions/" + str(result["id"])).json() == result
    assert admin.get("/api/equipment/PMP-102").json()["risk"] == "Review"
    with TestClient(create_app(config, admin.app.state.predictor)) as reboot:
        reboot.cookies.update(admin.cookies)
        assert reboot.get("/api/predictions/" + str(result["id"])).json() == result


def test_csv_atomic_import(engineer):
    head = "equipment_id,air_temp,process_temp,rpm,torque,tool_wear\n"
    row = "PMP-102,300,311,1500,45,99\n"

    def count():
        return engineer.get("/api/readings").json()["total"]

    def send(data):
        return engineer.post(
            "/api/readings/import", files={"file": ("input.csv", data, "text/csv")}
        )

    original = count()
    for invalid in [
        head,
        head + row + row.replace("1500", "oops"),
        head + row + row.replace("PMP", "XXX"),
        "rpm\n1",
        head + row * 501,
        head + row.strip() + ",42",
    ]:
        assert send(invalid).status_code in (404, 422)
    assert count() == original
    assert send(head + 2 * row).json() == {"imported": 2}
    assert count() == original + 2


def test_dashboard_and_alert_lifecycle(engineer, reading):
    filters = {"equipment_id": reading["equipment_id"]}

    def summary():
        return engineer.get("/api/dashboard/summary", params=filters).json()

    before = summary()
    assert before["total"] == 1 and before["normal"] == 1
    pid = engineer.post("/api/predictions", json=reading).json()["id"]
    assert summary()["elevated"] == 1 and summary()["active_alerts"] == before["active_alerts"] + 1
    latest = engineer.get("/api/dashboard/trends", params=filters).json()[-1]
    assert latest["id"] == pid
    alert = engineer.get("/api/alerts", params=filters).json()["items"][0]
    assert alert["prediction_id"] == pid
    assert engineer.patch(f"/api/alerts/{alert['id']}", json={"acknowledged": True}).json()[
        "acknowledged"
    ]
    assert summary()["active_alerts"] == before["active_alerts"]
    assert (
        engineer.get("/api/dashboard/summary?from_date=2025-01-02&to_date=2025-01-01").status_code
        == 422
    )


def test_concurrent_order_creation(engineer, work, config):
    def submit(_):
        return engineer.post("/api/maintenance", json=work).status_code

    with ThreadPoolExecutor(4) as pool:
        assert sorted(pool.map(submit, range(4))) == [201, 409, 409, 409]
    with connection(config.db) as db:
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"


def test_workflow_and_cancellation(engineer, work):
    start = engineer.get("/api/dashboard/summary").json()["open_orders"]
    url = "/api/maintenance"
    resp = engineer.post(url, json=work)
    assert resp.status_code == 201
    item = url + "/" + str(resp.json()["id"])
    assert engineer.patch(item, json={"status": "Completed"}).status_code == 409
    for status in ["Scheduled", "In Progress", "Completed"]:
        assert engineer.patch(item, json={"status": status}).json()["status"] == status
    final = engineer.get(item).json()
    assert len(final["events"]) == 4 and final["completed_at"]
    assert engineer.get("/api/dashboard/summary").json()["open_orders"] == start
    assert (
        engineer.patch(item, json={"status": "Cancelled", "reason": "invalid"}).status_code == 409
    )
    reopened = engineer.post(url, json=work)
    item = url + "/" + str(reopened.json()["id"])
    assert engineer.patch(item, json={"status": "Cancelled"}).status_code == 422
    assert (
        engineer.patch(item, json={"status": "Cancelled", "reason": "Superseded"}).json()[
            "cancel_reason"
        ]
        == "Superseded"
    )


def test_preventive_schedule_and_suggestion_approval(admin, asset, work, reading):
    admin.post("/api/equipment", json=asset)
    code = asset["id"]

    def pending():
        return admin.get("/api/suggestions", params={"equipment_id": code}).json()["items"]

    assert len(pending()) == 1 and pending()[0]["category"] == "Preventive"
    for _ in range(3):
        assert admin.post("/api/predictions", json={**reading, "equipment_id": code}).is_success
    assert len(pending()) == 2
    for recommendation in pending():
        data = {
            **work,
            "equipment_id": code,
            "suggestion_id": recommendation["id"],
            "category": recommendation["category"],
        }
        result = admin.post("/api/maintenance", json=data)
        assert result.status_code == 201
        assert admin.post("/api/maintenance", json=data).status_code == 409
        for status in ("Scheduled", "In Progress", "Completed"):
            assert admin.patch(
                "/api/maintenance/" + str(result.json()["id"]), json={"status": status}
            ).is_success
    assert pending() == []
    assert (
        admin.get("/api/equipment/" + code).json()["next_due"]
        == (utc().date() + timedelta(days=30)).isoformat()
    )


def test_diagnostics_and_evidence(admin, asset, reading):
    admin.post("/api/equipment", json=asset)
    request = {"equipment_id": asset["id"]}

    def run():
        return admin.post("/api/troubleshooting", json=request).json()

    assert run()["findings"][0]["rule"] == "missing"
    admin.post(
        "/api/predictions",
        json={
            **reading,
            **request,
            "air_temp": 305,
            "process_temp": 300,
            "rpm": 1150,
            "torque": 72,
        },
    )
    result = run()
    assert {r["rule"] for r in result["findings"]} == {
        "temperature",
        "wear",
        "torque",
        "speed",
        "conflict",
        "multiple",
    }
    assert all(r["verification"] and r["evidence"] for r in result["findings"])
    assert admin.get("/api/troubleshooting/history", params=request).json()["items"][0] == result
    assert admin.post("/api/troubleshooting/" + str(result["id"]) + "/suggest").is_success
    assert diagnose({**reading, "tool_wear": 15, "recorded_at": "now"})[0]["rule"] == "reference"


def test_simulator_lifecycle_and_repeatability(engineer):
    assert sample("A", "combined", 4) == sample("A", "combined", 4)

    def cmd(action):
        return engineer.post(
            "/api/simulation",
            json={"action": action, "equipment_id": "PMP-102", "speed": 5, "scenario": "heat"},
        ).json()

    assert cmd("start")["state"] == "running"
    for _ in range(80):
        if engineer.get("/api/simulation").json()["count"]:
            break
        time.sleep(0.05)
    state = cmd("pause")
    assert state["count"] > 0 and state["state"] == "paused"
    assert engineer.get("/api/readings").json()["items"][0]["source"] == "simulator"
    assert cmd("stop")["state"] == "stopped"


def test_csv_and_report_filters(admin, asset):
    asset["notes"] = "  =2+2"
    admin.post("/api/equipment", json=asset)
    for name in (
        "equipment",
        "maintenance",
        "readings",
        "predictions",
        "alerts",
        "performance",
        "model",
    ):
        path = "/api/reports/" + name
        report = admin.get(path).json()
        response = admin.get(path + "/export")
        assert (
            response.status_code == 200 and "attachment" in response.headers["content-disposition"]
        )
        rows = list(csv.DictReader(io.StringIO(response.content.decode("utf-8-sig"))))
        assert len(rows) == report["total"] > 0
        if name == "equipment":
            assert next(r for r in rows if r["id"] == asset["id"])["notes"].startswith("'")
        if name != "model":
            assert admin.get(path + "?equipment_id=unknown").json()["total"] == 0
