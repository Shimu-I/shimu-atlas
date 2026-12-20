"""A server on the internet must not let a stranger in, claim the account, or keep PDFs on a disk that is wiped."""
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlmodel import SQLModel

from backend.config import Settings
from backend.main import create_app
from backend.tests.conftest import CREDS, TEST_DB_URL, reset_postgres

KEY = "k" * 20


def make(tmp_path, **over) -> Settings:
    base = dict(data_dir=tmp_path / "data", database_url=TEST_DB_URL, frontend_dist=tmp_path / "no-dist",
                auth_required=True, _env_file=None)
    return Settings(**{**base, **over})


@pytest.fixture
def public_client(tmp_path):
    app = create_app(make(tmp_path, public=True, setup_token=KEY))
    with TestClient(app, base_url="https://testserver") as c:   # secure cookies are only sent over https
        if TEST_DB_URL:
            reset_postgres(app.state.engine)
        SQLModel.metadata.create_all(app.state.engine)
        yield c
        if TEST_DB_URL:
            app.state.engine.dispose()


def test_public_refuses_to_start_without_login(tmp_path):
    with pytest.raises(ValidationError, match="ATLAS_AUTH_REQUIRED"):
        make(tmp_path, public=True, auth_required=False, setup_token=KEY)


@pytest.mark.parametrize("token", [None, "", "short"])
def test_public_refuses_to_start_without_a_strong_setup_key(tmp_path, token):
    with pytest.raises(ValidationError, match="ATLAS_SETUP_TOKEN"):
        make(tmp_path, public=True, setup_token=token)


def test_public_forces_secure_cookies_and_no_server_pdfs(tmp_path):
    s = make(tmp_path, public=True, setup_token=KEY, cookie_secure=False, allow_server_pdfs=True)
    assert s.cookie_secure is True and s.allow_server_pdfs is False


def test_not_public_is_unchanged(tmp_path):
    s = make(tmp_path)
    assert s.public is False and s.allow_server_pdfs is True and s.setup_token is None


def test_setup_needs_the_key(public_client):
    assert public_client.get("/api/auth/status").json()["setup_key_required"] is True
    assert public_client.post("/api/auth/setup", json=CREDS).status_code == 403
    assert public_client.post("/api/auth/setup", json={**CREDS, "setup_key": "wrong"}).status_code == 403
    assert public_client.get("/api/auth/me").status_code == 401           # nothing was created
    r = public_client.post("/api/auth/setup", json={**CREDS, "setup_key": KEY})
    assert r.status_code == 201
    assert "secure" in r.headers["set-cookie"].lower()


def test_wrong_setup_keys_are_rate_limited(public_client):
    codes = [public_client.post("/api/auth/setup", json={**CREDS, "setup_key": "x"}).status_code for _ in range(7)]
    assert codes[:5] == [403] * 5 and codes[5] == 429
    assert public_client.post("/api/auth/setup", json={**CREDS, "setup_key": KEY}).status_code == 429


def test_the_key_does_not_matter_once_the_account_exists(public_client):
    public_client.post("/api/auth/setup", json={**CREDS, "setup_key": KEY})
    r = public_client.post("/api/auth/setup", json={"username": "other", "password": "another long pass", "setup_key": KEY})
    assert r.status_code == 409


def test_public_server_does_not_keep_pdfs(public_client):
    public_client.post("/api/auth/setup", json={**CREDS, "setup_key": KEY})
    r = public_client.post("/api/books/upload", files={"file": ("a.pdf", b"%PDF-1.4", "application/pdf")})
    assert r.status_code == 403 and "device" in r.json()["detail"]


def test_public_api_needs_login(public_client):
    for path in ("/api/books", "/api/notes", "/api/sync/pull", "/api/dashboard"):
        assert public_client.get(path).status_code == 401, path


def test_health_stays_open_for_the_host_check(public_client):
    assert public_client.get("/api/health").status_code == 200
