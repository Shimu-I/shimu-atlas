import os

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlmodel import SQLModel

import backend.models  # noqa: F401
from backend.config import Settings
from backend.main import create_app

CREDS = {"username": "shimu", "password": "correct horse battery"}

# Set ATLAS_TEST_DATABASE_URL=postgresql://user:pass@host:port/dbname to run the whole suite on PostgreSQL.
# The database is wiped for every test, so point it at a throwaway database. Without it, tests use SQLite.
TEST_DB_URL = os.environ.get("ATLAS_TEST_DATABASE_URL")


def reset_postgres(engine) -> None:
    with engine.begin() as conn:
        conn.execute(text("DROP SCHEMA public CASCADE"))
        conn.execute(text("CREATE SCHEMA public"))


@pytest.fixture
def settings(tmp_path) -> Settings:
    return Settings(
        data_dir=tmp_path / "data",
        database_url=TEST_DB_URL,
        frontend_dist=tmp_path / "no-dist",
        auth_required=True,
        _env_file=None,
    )


@pytest.fixture
def client(settings):
    app = create_app(settings)
    with TestClient(app) as c:
        if TEST_DB_URL:
            reset_postgres(app.state.engine)
        SQLModel.metadata.create_all(app.state.engine)
        yield c
        if TEST_DB_URL:
            app.state.engine.dispose()


@pytest.fixture
def logged_in(client):
    r = client.post("/api/auth/setup", json=CREDS)
    assert r.status_code == 201
    return client
