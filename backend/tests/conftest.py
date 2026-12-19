"""Per-test SQLite workspaces. The fixture scorer has no benchmark significance."""

import re
import secrets
import shutil

import pytest
from fastapi.testclient import TestClient

from backend.app.auth import seed_accounts
from backend.app.main import create_app
from backend.app.store import Config, initialize


class FixtureModel:
    metadata = {"threshold": 0.6, "model": "fixture", "version": "tests"}
    metrics = {**metadata, "dataset_size": 0, "test": {"confusion_matrix": [[0, 0], [0, 0]]}}

    def explain(self, rows):
        return [(min(row["tool_wear"] / 300, 1), ["fixture"]) for row in rows]


@pytest.fixture(scope="session")
def template(tmp_path_factory):
    # Copy the closed, account-only database. Each test still gets an
    # independent SQLite file, but Argon2 need not hash four users per test.
    root = tmp_path_factory.mktemp("identities")
    config = Config(root / "db", root / "private")
    initialize(config.db, FixtureModel.metadata["threshold"])
    seed_accounts(config)
    return config


@pytest.fixture
def config(tmp_path, monkeypatch, template):
    monkeypatch.delenv("SMTP_HOST", raising=False)
    target = Config(tmp_path / "db", tmp_path / "private")
    target.home.mkdir()
    shutil.copyfile(template.db, target.db)
    shutil.copytree(template.private, target.private)
    return target


@pytest.fixture
def client(config):
    with TestClient(create_app(config, FixtureModel())) as api:
        yield api


@pytest.fixture
def login(client, config):
    def authenticate(role="admin", remember=False):
        text = (config.private / "DEMO_CREDENTIALS.md").read_text()
        password = re.search(rf"\| {role}@equipsense.test \| `([^`]+)`", text)[1]
        result = client.post(
            "/api/auth/login", json={"identifier": role, "password": password, "remember": remember}
        )
        assert result.status_code == 200
        client.headers["X-CSRF-Token"] = result.json()["csrf"]
        return password

    return authenticate


@pytest.fixture
def admin(client, login):
    login()
    return client


@pytest.fixture
def engineer(client, login):
    login("engineer")
    return client


@pytest.fixture
def registration():
    password = secrets.token_urlsafe(20)
    return dict(
        name="Alex",
        email="tester@equipsense.test",
        username="test_account",
        password=password,
        confirm_password=password,
    )


@pytest.fixture
def asset():
    return dict(
        id="DEMO-900",
        name="Demo pump",
        model="P4",
        location="Cell 3",
        product_type="L",
        commissioned_on="2021-02-01",
        last_inspection="2022-07-12",
        interval_days=30,
        notes="Check units",
    )


@pytest.fixture
def reading():
    return dict(
        equipment_id="PMP-102", air_temp=300, process_temp=312, rpm=1450, torque=47, tool_wear=210
    )


@pytest.fixture
def work():
    return dict(
        equipment_id="PMP-102",
        category="Repair",
        description="Review coupling record",
        priority="High",
        due_date="2027-03-15",
        technician="Alex",
    )
