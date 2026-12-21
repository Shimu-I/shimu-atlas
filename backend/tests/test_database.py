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


def test_uid_migration_keeps_existing_rows_and_logs_them(tmp_path):
    """A library that already has books, notes and bookmarks gets a unique uid for each and one log row each."""
    from sqlalchemy import create_engine, text

    url = _fresh_url(tmp_path, "uid.db")
    cfg = _config(url)
    command.upgrade(cfg, "0005")
    eng = create_engine(url)
    with eng.begin() as c:
        for i in (1, 2, 3):
            c.execute(text("INSERT INTO books (id, title, physical_copy, reading_status, created_at, updated_at) "
                           "VALUES (:i, 'B', false, 'not_started', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"), {"i": i})
        c.execute(text("INSERT INTO notes (id, body, origin, revision, created_at, updated_at) "
                       "VALUES (1, 'x', 'user', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"))
        c.execute(text("INSERT INTO bookmarks (id, book_id, page, created_at) VALUES (1, 1, 4, CURRENT_TIMESTAMP)"))
    command.upgrade(cfg, "head")
    with eng.connect() as c:
        for t, n in (("books", 3), ("notes", 1), ("bookmarks", 1)):
            uids = [r[0] for r in c.execute(text(f"SELECT uid FROM {t}"))]
            assert len(uids) == n and len(set(uids)) == n and all(len(u) == 36 for u in uids)
        assert c.execute(text("SELECT count(*) FROM change_log")).scalar() == 5
    command.downgrade(cfg, "0005")
    command.upgrade(cfg, "head")
    eng.dispose()


def test_cover_migration_up_down_up_keeps_books(tmp_path):
    from sqlalchemy import create_engine, text

    url = _fresh_url(tmp_path, "cov.db")
    cfg = _config(url)
    command.upgrade(cfg, "0007")
    eng = create_engine(url)
    with eng.begin() as c:
        c.execute(text("INSERT INTO books (id, uid, title, physical_copy, reading_status, created_at, updated_at) "
                       "VALUES (1, 'u-1', 'B', false, 'not_started', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"))
    command.upgrade(cfg, "head")
    with eng.begin() as c:
        c.execute(text("INSERT INTO book_covers (book_id, content) VALUES (1, :b)"), {"b": b"\xff\xd8\xff"})
        assert bytes(c.execute(text("SELECT content FROM book_covers WHERE book_id = 1")).scalar()) == b"\xff\xd8\xff"
    command.downgrade(cfg, "0007")
    command.upgrade(cfg, "head")
    with eng.connect() as c:
        assert c.execute(text("SELECT count(*) FROM books")).scalar() == 1
        assert c.execute(text("SELECT count(*) FROM book_covers")).scalar() == 0
    eng.dispose()
