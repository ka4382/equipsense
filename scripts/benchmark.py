"""Benchmark an isolated real-model deployment on a random loopback port.

Run from repository root with python -m scripts.benchmark.
The process owns an ephemeral database and never touches the interactive fleet.
"""

import argparse
import csv
import io
import json
import platform
import re
import socket
import threading
import time
from pathlib import Path
from tempfile import TemporaryDirectory

import httpx2 as httpx
import numpy as np
import uvicorn

from backend.app.main import create_app
from backend.app.store import Config, connection
from ml.predict import Predictor

WARMUPS = 5
SAMPLES = 50


def measure(callback):
    for _ in range(WARMUPS):
        callback()
    times = []
    for _ in range(SAMPLES):
        start = time.perf_counter()
        callback()
        times.append((time.perf_counter() - start) * 1000)
    return {
        key: round(float(np.percentile(times, p)), 3)
        for key, p in (("median_ms", 50), ("p95_ms", 95))
    }


def exercise(client, config, model):
    credentials = (config.private / "DEMO_CREDENTIALS.md").read_text()
    secret = re.search(r"\| engineer@equipsense.test \| `([^`]+)`", credentials)[1]
    session = client.post("/api/auth/login", json={"identifier": "engineer", "password": secret})
    client.headers["X-CSRF-Token"] = session.raise_for_status().json()["csrf"]

    def get(path):
        return client.get("/api/" + path).raise_for_status().json()

    def post(path, **data):
        return client.post("/api/" + path, json=data).raise_for_status().json()

    code = "LAT-107"
    sample = dict(air_temp=302, process_temp=310, rpm=1300, torque=70, tool_wear=220)
    expected = model.predict([{**sample, "product_type": "L"}])[0]
    prediction = post("predictions", equipment_id=code, **sample)
    assert abs(prediction["score"] - expected) < 1e-10 and prediction["failure"]
    assert get(f"predictions/{prediction['id']}") == prediction
    candidates = get("suggestions?equipment_id=" + code)["items"]
    proposal = next(s for s in candidates if s["prediction_id"] == prediction["id"])
    before = get("dashboard/summary")["open_orders"]
    fields = {
        k: proposal[k]
        for k in ("category", "description", "due_date", "equipment_id", "prediction_id")
    }
    work = post(
        "maintenance", **fields, priority="High", technician="QA", suggestion_id=proposal["id"]
    )
    assert get("dashboard/summary")["open_orders"] == before + 1
    for target in ["Scheduled", "In Progress", "Completed"]:
        event = client.patch(
            f"/api/maintenance/{work['id']}", json={"status": target}
        ).raise_for_status()
        assert event.json()["status"] == target
    assert get("dashboard/summary")["open_orders"] == before
    exported = client.get("/api/reports/maintenance/export").raise_for_status()
    records = csv.DictReader(io.StringIO(exported.content.decode("utf-8-sig")))
    assert any(row["id"] == str(work["id"]) and row["status"] == "Completed" for row in records)

    normal = dict(
        equipment_id=code, air_temp=300, process_temp=310, rpm=1500, torque=40, tool_wear=60
    )
    result = {
        "model": model.metadata["model"],
        "version": model.metadata["version"],
        "samples_per_operation": SAMPLES,
        "warmups": WARMUPS,
        "python": platform.python_version(),
        "platform": platform.system(),
        "api_prediction": measure(lambda: post("predictions", **normal)),
        "api_summary": measure(lambda: get("dashboard/summary")),
        "api_trends": measure(lambda: get("dashboard/trends")),
        "api_dashboard_pair": measure(lambda: (get("dashboard/summary"), get("dashboard/trends"))),
    }
    with connection(config.db) as db:
        query = (
            "SELECT * FROM readings WHERE equipment_id=? ORDER BY recorded_at DESC,id DESC LIMIT 20"
        )
        result["database_history"] = measure(lambda: db.execute(query, (code,)).fetchall())
        result["readings"] = db.execute("SELECT count(*) FROM readings").fetchone()[0]
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
    return result


def benchmark():
    model = Predictor()
    with TemporaryDirectory() as folder, socket.socket() as sock:
        path = Path(folder)
        config = Config(path / "state", path / "private")
        app = create_app(config, model)
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app, log_level="warning", access_log=False))
        thread = threading.Thread(target=server.run, kwargs={"sockets": [sock]}, daemon=True)
        thread.start()
        try:
            start = time.monotonic()
            while not server.started:
                if not thread.is_alive() or time.monotonic() - start > 90:
                    raise RuntimeError("Benchmark server startup failed")
                time.sleep(0.05)
            with httpx.Client(
                base_url=f"http://127.0.0.1:{port}", timeout=30, trust_env=False
            ) as client:
                return exercise(client, config, model)
        finally:
            server.should_exit = True
            thread.join(15)
            assert not thread.is_alive()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    from threadpoolctl import threadpool_limits

    with threadpool_limits(limits=2):
        output = json.dumps(benchmark(), indent=2)
    if args.output:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(output + "\n", encoding="utf-8")
    print(output)
