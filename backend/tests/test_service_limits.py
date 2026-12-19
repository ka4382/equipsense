from dataclasses import replace
from unittest.mock import patch

import pytest
from fastapi.testclient import TestClient

from backend.app import bootstrap, simulation
from backend.app.main import create_app
from backend.app.store import connection, utc


def test_bootstrap_preserves_accounts(monkeypatch, tmp_path):
    home = tmp_path / "runtime"
    private = tmp_path / "credentials"
    monkeypatch.setenv("EQUIPSENSE_HOME", str(home))
    monkeypatch.setenv("EQUIPSENSE_PRIVATE", str(private))
    monkeypatch.setenv("EQUIPSENSE_DEMO", "1")
    bootstrap.main()
    file = private / "DEMO_CREDENTIALS.md"
    first = file.read_bytes()
    bootstrap.main()
    assert first == file.read_bytes()
    with connection(home / "equipsense.sqlite") as db:
        assert db.execute("SELECT count(*) FROM users").fetchone()[0] == 4


def test_disabled_tour_and_secure_cookie(config, client, login):
    password = login()
    with TestClient(
        create_app(replace(config, demo=False, secure=True), client.app.state.predictor),
        base_url="https://localhost",
    ) as private:
        assert private.post("/api/auth/demo").status_code == 403
        result = private.post("/api/auth/login", json={"identifier": "admin", "password": password})
        flags = result.headers["set-cookie"].lower()
        assert "secure" in flags and "httponly" in flags and "samesite=lax" in flags
        assert private.get("/api/auth/me").status_code == 200


def test_identity_validation_and_profile_update(client, login, registration):
    for invalid in [{"email": "invalid"}, {"confirm_password": "other"}]:
        assert (
            client.post("/api/auth/register", json={**registration, **invalid}).status_code == 422
        )
    login("viewer")
    assert client.patch("/api/auth/profile", json={"name": "Casey"}).json()["name"] == "Casey"
    assert client.get("/api/auth/me").json()["user"]["name"] == "Casey"


def test_configured_reset_delivery_uses_starttls(client, config, monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "smtp.example.test")
    monkeypatch.setenv("SMTP_FROM", "sender@equipsense.test")
    with patch("backend.app.auth.smtplib.SMTP") as smtp:
        assert (
            client.post(
                "/api/auth/forgot-password", json={"email": "admin@equipsense.test"}
            ).status_code
            == 200
        )
        server = smtp.return_value.__enter__.return_value
        server.starttls.assert_called_once()
        server.send_message.assert_called_once()
    assert not (config.private / "outbox").exists()


def test_telemetry_cap_and_validation(client, login, monkeypatch):
    login("engineer")
    monkeypatch.setattr(simulation, "MAX_SAMPLES", 0)
    assert (
        client.post(
            "/api/simulation", json={"action": "start", "equipment_id": "LAT-107"}
        ).status_code
        == 409
    )
    assert client.post("/api/simulation", json={"action": "pause"}).status_code == 409
    assert client.post("/api/simulation", json={"action": "stop", "speed": 6}).status_code == 422


def test_utc_range_filter_and_model_metadata(admin):
    today = utc().date().isoformat()
    assert admin.get("/api/model/metadata").json()["threshold"] == 0.6
    assert admin.get("/api/model/metrics").json()["version"] == "tests"
    report = admin.get(
        "/api/reports/readings", params={"from_date": today, "to_date": today}
    ).json()
    assert all(row["recorded_at"].startswith(today) for row in report["items"])
    assert admin.get("/api/dashboard/summary?status=offline").json()["total"] == 0
    assert admin.get("/api/dashboard/summary?to_date=2001-01-01").json()["recent"] == 0


@pytest.mark.parametrize("scenario", ["normal", "heat", "wear", "torque", "combined"])
def test_scenarios_validate_across_ramp(scenario):
    early = simulation.sample("TEST", scenario, 0)
    late = simulation.sample("TEST", scenario, 18)
    if scenario == "heat":
        assert late.air_temp > early.air_temp
    elif scenario in ("wear", "combined"):
        assert late.tool_wear > 200
    elif scenario == "torque":
        assert late.torque > 60
    else:
        assert late.torque < 50
