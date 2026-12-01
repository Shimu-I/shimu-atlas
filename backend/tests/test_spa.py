import pytest
from fastapi.testclient import TestClient
from sqlmodel import SQLModel

from backend.config import Settings
from backend.main import create_app


@pytest.fixture
def web(tmp_path):
    dist = tmp_path / "dist"
    (dist / "assets").mkdir(parents=True)
    (dist / "index.html").write_text("<!doctype html><title>Atlas</title><div id=root></div>")
    (dist / "assets" / "app-abc123.js").write_text("console.log('app')")
    (dist / "sw.js").write_text("// service worker")
    (dist / "manifest.webmanifest").write_text('{"name":"Shimu Atlas"}')
    (dist / "icon-192.png").write_bytes(b"\x89PNG fake")
    (tmp_path / "secret.txt").write_text("TOP SECRET OUTSIDE DIST")
    app = create_app(Settings(data_dir=tmp_path / "data", frontend_dist=dist, _env_file=None))
    with TestClient(app) as c:
        SQLModel.metadata.create_all(app.state.engine)
        yield c


def test_root_and_deep_links_return_the_app(web):
    for path in ("/", "/library", "/library/3", "/settings"):
        r = web.get(path)
        assert r.status_code == 200 and "<div id=root>" in r.text, path
        assert r.headers["cache-control"] == "no-cache"


def test_app_page_has_a_strict_content_security_policy(web):
    csp = web.get("/").headers["content-security-policy"]
    assert "script-src 'self'" in csp and "frame-ancestors 'none'" in csp and "object-src 'none'" in csp
    assert "unsafe-eval" not in csp and "script-src 'self' 'unsafe-inline'" not in csp


def test_api_is_never_answered_with_the_app(web):
    r = web.get("/api/does-not-exist")
    assert r.status_code == 404 and r.headers["content-type"].startswith("application/json")
    assert web.get("/api").status_code == 404
    assert web.get("/api/health").json()["status"] == "ok"
    assert "content-security-policy" not in web.get("/api/health").headers  # CSP only on app pages


def test_hashed_assets_are_cached_but_updatable_files_are_not(web):
    a = web.get("/assets/app-abc123.js")
    assert a.status_code == 200 and "immutable" in a.headers["cache-control"]
    assert web.get("/sw.js").headers["cache-control"] == "no-cache"
    m = web.get("/manifest.webmanifest")
    assert m.headers["cache-control"] == "no-cache" and m.headers["content-type"].startswith("application/manifest+json")
    assert "max-age=86400" in web.get("/icon-192.png").headers["cache-control"]


def test_missing_file_with_extension_is_404_not_the_app(web):
    r = web.get("/assets/old-hash.js")
    assert r.status_code == 404 and "<div id=root>" not in r.text


@pytest.mark.parametrize("path", [
    "/../secret.txt", "/%2e%2e/secret.txt", "/..%2fsecret.txt", "/assets/../../secret.txt",
    "/%2e%2e%2f%2e%2e%2fetc/passwd", "//etc/passwd",
])
def test_path_traversal_cannot_read_files_outside_the_build(web, path):
    r = web.get(path)
    assert "TOP SECRET" not in r.text and "root:" not in r.text


def test_security_headers_on_every_response(web):
    for path in ("/", "/api/health", "/api/auth/status"):
        h = web.get(path).headers
        assert h["x-content-type-options"] == "nosniff" and h["referrer-policy"] == "no-referrer"


def test_without_a_build_the_backend_still_runs_api_only(client):
    assert client.get("/api/health").status_code == 200
    assert client.get("/").status_code == 404


def test_head_requests_work_for_the_app_and_its_files(web):
    for path in ("/", "/library/3", "/manifest.webmanifest", "/assets/app-abc123.js"):
        r = web.head(path)
        assert r.status_code == 200 and r.content == b"", path
    assert web.head("/assets/old-hash.js").status_code == 404
