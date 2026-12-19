"""Integration tests verifying the real trained AI4I model artifact inside FastAPI."""

import re

import pytest
from fastapi.testclient import TestClient

from backend.app.main import create_app
from backend.app.store import Config
from ml.predict import Predictor
from ml.schema import ARTIFACTS


@pytest.mark.skipif(
    not (ARTIFACTS / "pipeline.joblib").exists(),
    reason="Local trained model artifact not built yet; run python -m ml.train",
)
def test_api_predictions_match_direct_trained_model(tmp_path):
    predictor = Predictor(ARTIFACTS)
    config = Config(tmp_path / "runtime", tmp_path / "private")
    with TestClient(create_app(config, predictor)) as client:
        health = client.get("/health").json()
        assert health["status"] == "ok"
        assert health["version"] == predictor.metadata["version"]
        assert health["version"] != "tests"
        assert client.get("/api/model/metadata").json()["model"] == predictor.metadata["model"]
        assert client.get("/api/model/metrics").json()["dataset_size"] == 10000

        creds = (config.private / "DEMO_CREDENTIALS.md").read_text(encoding="utf-8")
        password = re.search(r"\| engineer@equipsense.test \| `([^`]+)`", creds)[1]
        login = client.post(
            "/api/auth/login", json={"identifier": "engineer", "password": password}
        )
        assert login.status_code == 200
        client.headers["X-CSRF-Token"] = login.json()["csrf"]

        cases = [
            ("LAT-107", "L", dict(air_temp=300.0, process_temp=310.0, rpm=1500.0, torque=40.0, tool_wear=60.0)),
            ("LAT-107", "L", dict(air_temp=302.0, process_temp=310.0, rpm=1300.0, torque=70.0, tool_wear=220.0)),
            ("PRS-103", "H", dict(air_temp=303.2, process_temp=311.5, rpm=1360.0, torque=52.0, tool_wear=180.0)),
        ]
        for code, ptype, sample in cases:
            expected_score, expected_notes = predictor.explain([{**sample, "product_type": ptype}])[0]
            resp = client.post("/api/predictions", json={"equipment_id": code, **sample})
            assert resp.status_code == 201
            body = resp.json()
            assert body["model"] == predictor.metadata["model"]
            assert body["version"] == predictor.metadata["version"]
            assert body["score"] == pytest.approx(expected_score, abs=1e-10)
            assert body["failure"] == (expected_score >= predictor.metadata["threshold"])
            assert body["contributors"] == expected_notes
