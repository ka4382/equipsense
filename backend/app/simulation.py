"""Bounded, deterministic demonstration telemetry. Never controls hardware."""

import logging
import random
import threading
from datetime import timedelta
from typing import Literal

from fastapi import APIRouter, HTTPException, Request

from .auth import Input, Signed, Writer
from .fleet import Asset, Reading, asset, insert_asset, save
from .service import ChangeStatus, CreateOrder, create_order, transition
from .store import audit, connection, stamp, utc

router = APIRouter(prefix="/api", tags=["Simulation"])
Scenario = Literal["normal", "heat", "wear", "torque", "combined"]
MAX_SAMPLES = 5000


class Control(Input):
    action: Literal["start", "pause", "stop"]
    equipment_id: str = ""
    scenario: Scenario = "normal"
    speed: Literal[1, 2, 5] = 1


def sample(code, scenario, index, when=None):
    rng = random.Random(f"EquipSense:{code}:{index}")
    ramp = min(index / 16, 1)
    air = 298.7 + rng.uniform(-1.1, 1.1)
    process = air + 10.7 + rng.uniform(-0.6, 0.6)
    rpm = 1510 + rng.uniform(-85, 85)
    torque = 39 + rng.uniform(-4, 4)
    wear = 30 + index % 100
    if scenario == "heat":
        air += 6 * ramp
        process += 7 * ramp
    if scenario in ("wear", "combined"):
        wear = 170 + round(ramp * 65)
    if scenario in ("torque", "combined"):
        torque = 55 + 15 * ramp + rng.uniform(-1, 1)
    if scenario == "combined":
        air = 302 + rng.uniform(-0.4, 0.4)
        process = air + 8
        rpm = 1300 + rng.uniform(-20, 20)
    return Reading(
        equipment_id=code,
        air_temp=round(air, 1),
        process_temp=round(process, 1),
        rpm=round(rpm),
        torque=round(torque, 1),
        tool_wear=wear,
        recorded_at=when,
    )


def seed(path, predictor):
    """Only populate a brand new fleet. Sample timestamps are invented."""
    with connection(path, True) as db:
        if db.execute("SELECT 1 FROM equipment LIMIT 1").fetchone():
            return
        now = utc() - timedelta(minutes=1)
        examples = [
            ("MTR-101", "Spindle drive", "SD-420", "Machining", "L", "combined"),
            ("PMP-102", "Coolant pump", "CP-70", "Machining", "M", "normal"),
            ("PRS-103", "Hydraulic press", "HP-180", "Forming", "H", "heat"),
            ("CNV-104", "Transfer conveyor", "TC-90", "Assembly", "L", "normal"),
            ("FAN-105", "Extraction fan", "EF-55", "Finishing", "M", "wear"),
            ("MTR-106", "Feed drive", "FD-250", "Forming", "M", "torque"),
            ("LAT-107", "Turning station", "TS-60", "Machining", "L", "normal"),
            ("PMP-108", "Circulation pump", "CP-75", "Finishing", "H", "normal"),
            ("MIX-109", "Blend mixer", "BM-80", "Forming", "M", "normal"),
            ("DRL-110", "Drill head", "DH-300", "Assembly", "L", "normal"),
            ("CMP-111", "Air compressor", "AC-250", "Utilities", "H", "normal"),
            ("GRD-112", "Surface grinder", "SG-80", "Finishing", "M", "normal"),
        ]
        rows = []
        for i, (code, name, model, location, product, scenario) in enumerate(examples):
            insert_asset(
                db,
                Asset(
                    id=code,
                    name=name,
                    model=model,
                    location=location,
                    product_type=product,
                    commissioned_on=now.date() - timedelta(days=700 + i * 20),
                    last_inspection=now.date() - timedelta(days=10 + 6 * i),
                    interval_days=60,
                    notes="Fictional demonstration equipment",
                ),
            )
            for j in range(36):
                when = now - timedelta(hours=(35 - j) * 4, minutes=i)
                rows.append(sample(code, scenario if j >= 30 else "normal", j, when))
        save(db, predictor, sorted(rows, key=lambda r: r.recorded_at), "simulation", seed=True)
        for i, (code, category, task, days, stage) in enumerate(
            [
                ("PMP-102", "Inspection", "Verify coolant reading history", -2, 1),
                ("FAN-105", "Preventive", "Review fan service interval", 1, 2),
                ("PRS-103", "Inspection", "Check temperature records", 2, 0),
                ("CNV-104", "Preventive", "Review conveyor service history", 5, 1),
                ("CMP-111", "Inspection", "Confirm sensor mapping", 8, 0),
                ("DRL-110", "Repair", "Review drill head service record", -3, 3),
                ("MIX-109", "Overhaul", "Record planned overhaul review", -1, 3),
            ]
        ):
            at = now - timedelta(days=7, hours=i)
            oid = create_order(
                db,
                CreateOrder(
                    equipment_id=code,
                    category=category,
                    description=task,
                    priority=["High", "Medium", "Low"][i % 3],
                    technician=["Casey", "Riley", "Morgan"][i % 3],
                    due_date=now.date() + timedelta(days=days),
                    notes="Demonstration work",
                ),
                stamp(at),
            )
            for n, status in enumerate(["Scheduled", "In Progress", "Completed"][:stage], 1):
                transition(db, oid, ChangeStatus(status=status), stamp(at + timedelta(days=n)))


def idle():
    return dict(state="stopped", equipment_id="", scenario="normal", speed=1, count=0)


class Simulator:
    def __init__(self, path, predictor):
        self.path = path
        self.predictor = predictor
        self.lock = threading.Lock()
        self.command = threading.Event()
        self.closed = False
        self.status = idle()
        self.thread = threading.Thread(target=self.run, daemon=True, name="simulator")
        self.thread.start()

    def close(self):
        self.closed = True
        self.command.set()
        self.thread.join(timeout=12)

    def control(self, data, username):
        with self.lock, connection(self.path, True) as db:
            s = self.status
            if data.action == "start":
                code = asset(db, data.equipment_id, True)["id"]
                if (
                    db.execute("SELECT count(*) FROM readings WHERE source='simulator'").fetchone()[
                        0
                    ]
                    >= MAX_SAMPLES
                ):
                    raise HTTPException(409, "The simulation storage limit has been reached")
                if s["state"] == "stopped" or (s["equipment_id"], s["scenario"]) != (
                    code,
                    data.scenario,
                ):
                    s["count"] = 0
                s.update(
                    state="running", equipment_id=code, scenario=data.scenario, speed=data.speed
                )
            elif data.action == "pause":
                if s["state"] != "running":
                    raise HTTPException(409, "Simulation is not running")
                s["state"] = "paused"
            else:
                s["state"] = "stopped"
            audit(db, username, "simulation " + data.action, s["equipment_id"])
            self.command.set()
            return dict(s)

    def refresh_schedule(self):
        from .fleet import suggest

        with connection(self.path, True) as db:
            for row in db.execute("""SELECT * FROM fleet WHERE status='active'
                                AND next_due<=date('now','+14 days')
                                AND NOT EXISTS (SELECT 1 FROM suggestions s WHERE s.equipment_id=fleet.id
                                AND s.category='Preventive' AND s.pending=1)""").fetchall():
                suggest(db, row["id"], "Preventive", "Scheduled interval review", row["next_due"])

    def run(self):
        delay = 0
        last_review = None
        while True:
            self.command.wait(delay)
            self.command.clear()
            if self.closed:
                return
            # Roll over at UTC midnight, even when no client is connected.
            delay = 60
            if utc().date() != last_review:
                try:
                    self.refresh_schedule()
                    last_review = utc().date()
                except Exception:
                    logging.exception("Could not refresh the preventive schedule")
            with self.lock:
                s = self.status
                if s["state"] != "running":
                    continue
                try:
                    with connection(self.path, True) as db:
                        if (
                            db.execute(
                                "SELECT count(*) FROM readings WHERE source='simulator'"
                            ).fetchone()[0]
                            >= MAX_SAMPLES
                        ):
                            s["state"] = "stopped"
                            continue
                        row = sample(s["equipment_id"], s["scenario"], s["count"])
                        save(db, self.predictor, [row], "simulator")
                    s["count"] += 1
                    delay = 5 / s["speed"]
                except Exception:
                    s["state"] = "stopped"
                    logging.exception("Simulation paused after a storage or validation failure")


@router.get("/simulation")
def status(request: Request, session: Signed):
    if session.user.role == "demo":
        return idle()
    worker = request.app.state.simulator
    with worker.lock:
        return dict(worker.status)


@router.post("/simulation")
def control(data: Control, user: Writer, request: Request):
    return request.app.state.simulator.control(data, user.username)
