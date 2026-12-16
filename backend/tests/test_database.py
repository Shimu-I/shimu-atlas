from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy import inspect, text
from sqlalchemy.exc import IntegrityError

from backend.database.session import make_engine
from backend.tests.conftest import TEST_DB_URL, reset_postgres

ROOT = Path(__file__).resolve().parents[2]


def _fresh_url(tmp_path, name: str) -> str:
    """A brand-new empty database: a temp SQLite file, or the (wiped) PostgreSQL test database."""
    if TEST_DB_URL:
        url = TEST_DB_URL.replace("postgresql://", "postgresql+psycopg://", 1)
        engine = make_engine(url)
        reset_postgres(engine)
        engine.dispose()
        return url
    return f"sqlite:///{tmp_path / name}"


def _config(url: str) -> Config:
    cfg = Config(str(ROOT / "alembic.ini"))
    cfg.set_main_option("script_location", str(ROOT / "backend" / "migrations"))
    cfg.set_main_option("sqlalchemy.url", url)
    return cfg


def test_health_is_public_and_reports_ai_optional(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok" and body["database"] == "ok"
    assert body["database_engine"] == ("postgresql" if TEST_DB_URL else "sqlite")
    assert body["ai"] == "not_configured"


def test_foreign_keys_are_enforced(logged_in):
    """A link to a book or author that does not exist must be rejected by the database itself."""
    with logged_in.app.state.engine.begin() as conn:
        with pytest.raises(IntegrityError):
            conn.execute(text("INSERT INTO book_authors (book_id, author_id, position) VALUES (999, 999, 0)"))


@pytest.mark.skipif(bool(TEST_DB_URL), reason="SQLite-only setting")
def test_sqlite_wal_enabled(client):
    with client.app.state.engine.connect() as conn:
        assert conn.execute(text("PRAGMA journal_mode")).scalar().lower() == "wal"


def test_migrations_create_schema_on_fresh_database(tmp_path):
    url = _fresh_url(tmp_path, "fresh.db")
    command.upgrade(_config(url), "head")
    engine = make_engine(url)
    tables = set(inspect(engine).get_table_names())
    engine.dispose()
    assert {"users", "sessions", "books", "reading_progress", "alembic_version"} <= tables


def test_migrations_match_models(tmp_path):
    """No model change may be left without a migration."""
    from alembic.autogenerate import compare_metadata
    from alembic.migration import MigrationContext
    from sqlmodel import SQLModel

    url = _fresh_url(tmp_path, "check.db")
    command.upgrade(_config(url), "head")
    engine = make_engine(url)
    with engine.connect() as conn:
        diff = compare_metadata(MigrationContext.configure(conn), SQLModel.metadata)
    engine.dispose()
    assert diff == []


def test_migrations_can_be_reversed_and_reapplied(tmp_path):
    url = _fresh_url(tmp_path, "roundtrip.db")
    cfg = _config(url)
    command.upgrade(cfg, "head")
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
