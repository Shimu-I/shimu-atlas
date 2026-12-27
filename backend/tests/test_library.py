import pytest
from fastapi.testclient import TestClient
from sqlmodel import Session, select

from backend.config import Settings
from backend.main import create_app
from backend.models.library import BookCover, Author, BookFile, StatusEvent
from backend.tests.conftest import CREDS
from backend.tests.pdfs import make_pdf
from sqlmodel import SQLModel


def upload(c, data: bytes, name: str = "book.pdf"):
    return c.post("/api/books/upload", files={"file": (name, data, "application/pdf")})


def add(c, marker: str, title="Test Book", author="Ada Lovelace", **kw):
    r = upload(c, make_pdf(title=title, author=author, marker=marker, **kw), f"{marker}.pdf")
    assert r.status_code == 201, r.text
    return r.json()


def stored_files(c):
    s: Settings = c.app.state.settings
    return sorted(p.name for p in s.books_dir.iterdir()), sorted(p.name for p in s.covers_dir.iterdir())


# ------------------------------------------------------------------ upload

def test_upload_extracts_real_metadata_and_stores_by_hash(logged_in):
    b = add(logged_in, "x", title="Deep Learning", author="Ian Goodfellow; Yoshua Bengio and Aaron Courville", pages=4)
    assert b["title"] == "Deep Learning"
    assert b["authors"] == ["Ian Goodfellow", "Yoshua Bengio", "Aaron Courville"]
    assert b["pdf"]["page_count"] == 4 and b["has_cover"] is True
    assert b["reading_status"] == "not_started"
    books, covers = stored_files(logged_in)
    with Session(logged_in.app.state.engine) as db:
        sha = db.exec(select(BookFile)).one().sha256
    assert books == [f"{sha}.pdf"] and covers == []          # the cover lives in the database, not on the disk
    assert logged_in.get(f"/api/books/{b['id']}/cover").content[:3] == b"\xff\xd8\xff"


def test_title_falls_back_to_filename_when_metadata_missing_or_junk(logged_in):
    r = upload(logged_in, make_pdf(title=None, author=None, marker="m"), "hands_on_machine_learning.pdf")
    assert r.json()["title"] == "hands on machine learning" and r.json()["authors"] == []
    r = upload(logged_in, make_pdf(title="Microsoft Word - ch1.docx", marker="n"), "Clean Code.pdf")
    assert r.json()["title"] == "Clean Code"


def test_duplicate_pdf_is_rejected_even_under_another_filename(logged_in):
    data = make_pdf(marker="dup")
    first = upload(logged_in, data, "one.pdf").json()
    r = upload(logged_in, data, "renamed-copy.pdf")
    assert r.status_code == 409 and r.json()["book_id"] == first["id"]
    assert "already in your library" in r.json()["detail"]
    assert logged_in.get("/api/books").json()["total"] == 1
    assert len(stored_files(logged_in)[0]) == 1


def test_non_pdf_and_corrupt_pdf_rejected_without_leaving_files(logged_in):
    assert upload(logged_in, b"just some text", "notes.pdf").status_code == 422
    corrupt = b"%PDF-1.7\n" + b"garbage" * 50
    assert upload(logged_in, corrupt).status_code == 422
    assert stored_files(logged_in) == ([], [])
    assert logged_in.get("/api/books").json()["total"] == 0


def test_password_protected_pdf_rejected(logged_in):
    r = upload(logged_in, make_pdf(password="secret", marker="enc"))
    assert r.status_code == 422 and "Password" in r.json()["detail"]
    assert stored_files(logged_in) == ([], [])


def test_oversized_upload_rejected(tmp_path):
    app = create_app(Settings(data_dir=tmp_path / "d", max_upload_mb=1, _env_file=None))
    with TestClient(app) as c:
        SQLModel.metadata.create_all(app.state.engine)
        c.post("/api/auth/setup", json=CREDS)
        r = upload(c, b"%PDF-1.7\n" + b"0" * (2 * 1024 * 1024))
        assert r.status_code == 413
        assert stored_files(c) == ([], [])


# ------------------------------------------------------------------ auth

@pytest.mark.parametrize("method,path", [
    ("get", "/api/books"), ("get", "/api/books/1"), ("get", "/api/books/1/file"),
    ("get", "/api/books/1/cover"), ("patch", "/api/books/1"), ("delete", "/api/books/1"),
    ("post", "/api/books/upload"), ("get", "/api/categories"),
    ("post", "/api/books/physical"), ("put", "/api/books/1/cover"),
])
def test_every_library_endpoint_requires_login(client, method, path):
    assert getattr(client, method)(path).status_code == 401


# ------------------------------------------------------------------ list / search

def test_search_filter_sort_and_pagination(logged_in):
    add(logged_in, "1", title="Python Crash Course", author="Eric Matthes")
    add(logged_in, "2", title="Deep Learning", author="Ian Goodfellow")
    add(logged_in, "3", title="100% Pure_Python", author="Zed Shaw")
    ids = {b["title"]: b["id"] for b in logged_in.get("/api/books").json()["items"]}

    def titles(**params):
        return [b["title"] for b in logged_in.get("/api/books", params=params).json()["items"]]

    assert titles() == ["100% Pure_Python", "Deep Learning", "Python Crash Course"]
    assert titles(q="PYTHON") == ["100% Pure_Python", "Python Crash Course"]
    assert titles(q="goodfellow") == ["Deep Learning"]          # matches author
    assert titles(q="100%") == ["100% Pure_Python"]              # % is literal, not a wildcard
    assert titles(q="_") == ["100% Pure_Python"]                 # _ is literal too
    assert titles(q="nothing like this") == []

    logged_in.patch(f"/api/books/{ids['Deep Learning']}", json={"reading_status": "reading", "category": "AI", "rating": 5})
    logged_in.patch(f"/api/books/{ids['Python Crash Course']}", json={"rating": 3})
    assert titles(status="reading") == ["Deep Learning"]
    assert titles(category="ai") == ["Deep Learning"]
    assert titles(sort="rating", order="desc") == ["Deep Learning", "Python Crash Course", "100% Pure_Python"]  # unrated last
    assert titles(sort="added", order="desc")[0] == "100% Pure_Python"

    page2 = logged_in.get("/api/books", params={"page": 2, "page_size": 2}).json()
    assert page2["total"] == 3 and len(page2["items"]) == 1 and page2["page"] == 2


# ------------------------------------------------------------------ update

def test_patch_edits_metadata_and_authors(logged_in):
    b = add(logged_in, "p", title="Old Title", author="Wrong Name")
    r = logged_in.patch(f"/api/books/{b['id']}", json={
        "title": "Hands-On Machine Learning", "authors": ["Aurélien Géron"], "publisher": "O'Reilly",
        "publication_year": 2022, "isbn": "978-1-098-12597-4", "difficulty": "intermediate",
        "physical_copy": True, "category": "Machine Learning", "review": "Great.",
    })
    assert r.status_code == 200
    out = r.json()
    assert out["title"] == "Hands-On Machine Learning" and out["authors"] == ["Aurélien Géron"]
    assert out["category"] == "Machine Learning" and out["physical_copy"] is True and out["publication_year"] == 2022
    assert logged_in.get("/api/categories").json() == [{"name": "Machine Learning", "count": 1}]


def test_patch_clears_optional_fields_and_reuses_category_case_insensitively(logged_in):
    a, b = add(logged_in, "a"), add(logged_in, "b")
    logged_in.patch(f"/api/books/{a['id']}", json={"category": "NLP", "publisher": "X"})
    logged_in.patch(f"/api/books/{b['id']}", json={"category": "nlp"})
    assert logged_in.get("/api/categories").json() == [{"name": "NLP", "count": 2}]
    out = logged_in.patch(f"/api/books/{a['id']}", json={"category": "", "publisher": "  "}).json()
    assert out["category"] is None and out["publisher"] is None


@pytest.mark.parametrize("body", [
    {"title": ""}, {"title": None}, {"rating": 6}, {"rating": 0}, {"publication_year": 12},
    {"isbn": "123"}, {"reading_status": "finished"}, {"difficulty": "expert"},
])
def test_patch_rejects_invalid_values(logged_in, body):
    b = add(logged_in, "v")
    assert logged_in.patch(f"/api/books/{b['id']}", json=body).status_code == 422


def test_status_changes_are_recorded_and_never_automatic(logged_in):
    b = add(logged_in, "s")
    assert b["reading_status"] == "not_started"
    logged_in.patch(f"/api/books/{b['id']}", json={"reading_status": "reading"})
    logged_in.patch(f"/api/books/{b['id']}", json={"reading_status": "reading"})   # no change, no event
    logged_in.patch(f"/api/books/{b['id']}", json={"title": "Renamed"})             # unrelated edit, no event
    logged_in.patch(f"/api/books/{b['id']}", json={"reading_status": "completed"})
    with Session(logged_in.app.state.engine) as db:
        evs = db.exec(select(StatusEvent).order_by(StatusEvent.id)).all()
    assert [(e.old_status, e.new_status) for e in evs] == [("not_started", "reading"), ("reading", "completed")]
    assert len({e.event_id for e in evs}) == 2


def test_missing_book_is_404(logged_in):
    for call in (logged_in.get, logged_in.delete):
        assert call("/api/books/999").status_code == 404
    assert logged_in.patch("/api/books/999", json={"title": "x"}).status_code == 404


# ------------------------------------------------------------------ files

def test_pdf_is_served_with_range_support_and_cover_is_jpeg(logged_in):
    data = make_pdf(marker="rng", pages=5)
    b = upload(logged_in, data).json()
    full = logged_in.get(f"/api/books/{b['id']}/file")
    assert full.status_code == 200 and full.content == data
    assert full.headers["content-type"] == "application/pdf"
    assert full.headers["x-content-type-options"] == "nosniff"
    part = logged_in.get(f"/api/books/{b['id']}/file", headers={"Range": "bytes=0-9"})
    assert part.status_code == 206 and part.content == data[:10]
    cover = logged_in.get(f"/api/books/{b['id']}/cover")
    assert cover.status_code == 200 and cover.content[:3] == b"\xff\xd8\xff"


# ------------------------------------------------------------------ delete

def test_delete_removes_rows_files_and_orphans_but_keeps_other_books(logged_in):
    keep = add(logged_in, "keep", title="Keep", author="Shared Author")
    gone = add(logged_in, "gone", title="Gone", author="Shared Author; Only Here")
    logged_in.patch(f"/api/books/{gone['id']}", json={"reading_status": "reading", "category": "Temp"})
    assert logged_in.delete(f"/api/books/{gone['id']}").status_code == 204
    assert logged_in.get(f"/api/books/{gone['id']}").status_code == 404
    assert logged_in.get(f"/api/books/{keep['id']}/file").status_code == 200
    assert len(stored_files(logged_in)[0]) == 1
    with Session(logged_in.app.state.engine) as db:
        assert [c.book_id for c in db.exec(select(BookCover)).all()] == [keep["id"]]
        assert [a.name for a in db.exec(select(Author)).all()] == ["Shared Author"]
        assert db.exec(select(StatusEvent)).all() == []
    assert logged_in.get("/api/categories").json() == []


def test_deleted_pdf_can_be_added_again(logged_in):
    data = make_pdf(marker="again")
    first = upload(logged_in, data).json()
    logged_in.delete(f"/api/books/{first['id']}")
    assert upload(logged_in, data).status_code == 201


def test_filename_title_author_split():
    from backend.services.books import clean_title, title_author_from_filename as f

    assert f("Deep Learning - Ian Goodfellow.pdf") == ("Deep Learning", "Ian Goodfellow")
    assert f("The_Hundred-Page_Machine_Learning_Book_-_Andriy_Burkov.pdf") == (
        "The Hundred-Page Machine Learning Book", "Andriy Burkov")
    assert f("_OceanofPDF.com_Big_Trust_-_Shade_Zahrai.pdf") == ("Big Trust", "Shade Zahrai")
    assert f("Deep Learning - Ian Goodfellow (2016).pdf") == ("Deep Learning", "Ian Goodfellow")
    # Not name-like after the dash: do not invent an author.
    assert f("Python - 3rd Edition 2020.pdf") == ("Python - 3rd Edition 2020", None)
    assert f("notes.pdf") == ("notes", None)
    assert clean_title("OceanofPDF.com Big Trust", "x.pdf") == "Big Trust"
    assert clean_title("Real Embedded Title", "Other - Name.pdf") == "Real Embedded Title"


def test_upload_without_metadata_uses_filename_for_title_and_author(logged_in):
    r = logged_in.post(
        "/api/books/upload",
        files={"file": ("Deep Learning - Ian Goodfellow.pdf", make_pdf(title=None, author=None, marker="z"), "application/pdf")},
    )
    assert r.status_code == 201
    body = r.json()
    assert body["title"] == "Deep Learning"
    assert [a if isinstance(a, str) else a.get("name") for a in body["authors"]] == ["Ian Goodfellow"]


def test_embedded_author_wins_over_filename(logged_in):
    r = logged_in.post(
        "/api/books/upload",
        files={"file": ("Title - Someone Else.pdf", make_pdf(title="Real Title", author="Real Author", marker="y"), "application/pdf")},
    )
    body = r.json()
    assert body["title"] == "Real Title"
    assert [a if isinstance(a, str) else a.get("name") for a in body["authors"]] == ["Real Author"]


def _upload(c, pages=5, marker="p"):
    r = c.post("/api/books/upload", files={"file": ("b.pdf", make_pdf(pages=pages, marker=marker), "application/pdf")})
    assert r.status_code == 201
    return r.json()["id"]


def test_progress_starts_empty_then_saves_and_marks_reading(logged_in):
    bid = _upload(logged_in)
    assert logged_in.get(f"/api/books/{bid}/progress").json() is None
    r = logged_in.put(f"/api/books/{bid}/progress", json={"page": 3, "revision": 0})
    assert r.status_code == 200
    assert r.json()["page"] == 3 and r.json()["revision"] == 1 and r.json()["page_count"] == 5
    assert logged_in.get(f"/api/books/{bid}").json()["reading_status"] == "reading"
    with Session(logged_in.app.state.engine) as db:
        evs = db.exec(select(StatusEvent).where(StatusEvent.book_id == bid)).all()
    assert [(e.old_status, e.new_status) for e in evs] == [("not_started", "reading")]


def test_progress_never_completes_a_book_and_keeps_other_statuses(logged_in):
    bid = _upload(logged_in)
    logged_in.patch(f"/api/books/{bid}", json={"reading_status": "paused"})
    logged_in.put(f"/api/books/{bid}/progress", json={"page": 5, "revision": 0})
    assert logged_in.get(f"/api/books/{bid}").json()["reading_status"] == "paused"


def test_stale_device_cannot_overwrite_newer_progress(logged_in):
    bid = _upload(logged_in)
    logged_in.put(f"/api/books/{bid}/progress", json={"page": 2, "revision": 0})        # phone -> rev 1
    logged_in.put(f"/api/books/{bid}/progress", json={"page": 4, "revision": 1})        # phone -> rev 2
    stale = logged_in.put(f"/api/books/{bid}/progress", json={"page": 1, "revision": 1})  # laptop, old rev
    assert stale.status_code == 409
    assert stale.json()["current"]["page"] == 4 and stale.json()["current"]["revision"] == 2
    assert logged_in.get(f"/api/books/{bid}/progress").json()["page"] == 4


def test_progress_page_must_exist(logged_in):
    bid = _upload(logged_in, pages=3)
    assert logged_in.put(f"/api/books/{bid}/progress", json={"page": 4, "revision": 0}).status_code == 422
    assert logged_in.put(f"/api/books/{bid}/progress", json={"page": 0, "revision": 0}).status_code == 422
    assert logged_in.put("/api/books/999/progress", json={"page": 1, "revision": 0}).status_code == 404


def test_deleting_a_book_removes_its_progress(logged_in):
    from backend.models.library import ReadingProgress
    bid = _upload(logged_in)
    logged_in.put(f"/api/books/{bid}/progress", json={"page": 2, "revision": 0})
    assert logged_in.delete(f"/api/books/{bid}").status_code in (200, 204)
    with Session(logged_in.app.state.engine) as db:
        assert db.exec(select(ReadingProgress)).all() == []


def test_search_ignores_case_and_matches_authors(logged_in):
    logged_in.post("/api/books/upload", files={"file": ("x.pdf", make_pdf(title="Deep Learning", author="Ian Goodfellow", marker="s1"), "application/pdf")})
    logged_in.post("/api/books/upload", files={"file": ("y.pdf", make_pdf(title="Other Book", author="Someone", marker="s2"), "application/pdf")})
    titles = lambda q: [b["title"] for b in logged_in.get("/api/books", params={"q": q}).json()["items"]]  # noqa: E731
    assert titles("DEEP") == ["Deep Learning"]
    assert titles("goodFELLOW") == ["Deep Learning"]
    assert titles("100%") == []          # % is literal, not a wildcard


def test_same_file_uploaded_twice_at_once_is_stored_once(logged_in):
    from concurrent.futures import ThreadPoolExecutor

    from backend.models.library import BookFile

    data = make_pdf(title="Race", author="A", marker="race")

    def up(_):
        return logged_in.post("/api/books/upload", files={"file": ("race.pdf", data, "application/pdf")}).status_code

    with ThreadPoolExecutor(max_workers=4) as pool:
        codes = sorted(pool.map(up, range(4)))
    assert codes.count(201) == 1 and set(codes) <= {201, 409}
    with Session(logged_in.app.state.engine) as db:
        assert len(db.exec(select(BookFile)).all()) == 1
    stored = list((logged_in.app.state.settings.books_dir).glob("*.pdf"))
    assert len(stored) == 1


# ------------------------------------------------------------ bookmarks and reading sessions

SID = "11111111-1111-4111-8111-111111111111"


def test_bookmarks_add_list_relabel_delete(logged_in):
    bid = _upload(logged_in, pages=5)
    assert logged_in.get(f"/api/books/{bid}/bookmarks").json() == []
    r = logged_in.post(f"/api/books/{bid}/bookmarks", json={"page": 4, "label": "  Key idea "})
    assert r.status_code == 201 and r.json()["label"] == "Key idea"
    logged_in.post(f"/api/books/{bid}/bookmarks", json={"page": 2})
    again = logged_in.post(f"/api/books/{bid}/bookmarks", json={"page": 4, "label": "Renamed"})
    assert again.status_code == 200 and again.json()["id"] == r.json()["id"]
    items = logged_in.get(f"/api/books/{bid}/bookmarks").json()
    assert [(b["page"], b["label"]) for b in items] == [(2, None), (4, "Renamed")]
    assert logged_in.delete(f"/api/books/{bid}/bookmarks/{r.json()['id']}").status_code == 204
    assert logged_in.delete(f"/api/books/{bid}/bookmarks/{r.json()['id']}").status_code == 404
    assert len(logged_in.get(f"/api/books/{bid}/bookmarks").json()) == 1


def test_bookmark_rules(logged_in):
    a, b = _upload(logged_in, marker="ba"), _upload(logged_in, marker="bb")
    assert logged_in.post(f"/api/books/{a}/bookmarks", json={"page": 6}).status_code == 422
    assert logged_in.post(f"/api/books/{a}/bookmarks", json={"page": 0}).status_code == 422
    assert logged_in.post("/api/books/999/bookmarks", json={"page": 1}).status_code == 404
    bm = logged_in.post(f"/api/books/{a}/bookmarks", json={"page": 1}).json()
    # a bookmark cannot be deleted through a different book
    assert logged_in.delete(f"/api/books/{b}/bookmarks/{bm['id']}").status_code == 404
    assert len(logged_in.get(f"/api/books/{a}/bookmarks").json()) == 1


def test_reading_session_counts_only_plausible_time(logged_in):
    bid = _upload(logged_in)
    url = f"/api/books/{bid}/reading-sessions/{SID}"
    assert logged_in.get(f"/api/books/{bid}/reading-time").json()["total_seconds"] == 0
    # first report may claim at most 30 s, however large the number sent
    assert logged_in.put(url, json={"active_seconds": 5000, "page": 2}).json()["active_seconds"] == 30
    # a second report right away cannot add minutes of imaginary time (at most ~5 s slack)
    assert logged_in.put(url, json={"active_seconds": 9000, "page": 3, "pages_visited": 2}).json()["active_seconds"] <= 36
    # reports never go backwards
    assert logged_in.put(url, json={"active_seconds": 1, "page": 3}).json()["active_seconds"] >= 30
    rt = logged_in.get(f"/api/books/{bid}/reading-time").json()
    assert rt["sessions"] == 1 and 30 <= rt["total_seconds"] <= 41 and rt["last_read_at"]


def test_reading_session_rejects_bad_input(logged_in):
    bid = _upload(logged_in, pages=3)
    ok = f"/api/books/{bid}/reading-sessions/{SID}"
    assert logged_in.put(ok, json={"active_seconds": 5, "page": 9}).status_code == 422
    assert logged_in.put(ok, json={"active_seconds": -1, "page": 1}).status_code == 422
    assert logged_in.put(f"/api/books/{bid}/reading-sessions/not-a-uuid", json={"active_seconds": 1, "page": 1}).status_code == 422
    assert logged_in.put("/api/books/999/reading-sessions/" + SID, json={"active_seconds": 1, "page": 1}).status_code == 404
    other = _upload(logged_in, marker="o2")
    logged_in.put(ok, json={"active_seconds": 5, "page": 1})
    assert logged_in.put(f"/api/books/{other}/reading-sessions/{SID}", json={"active_seconds": 5, "page": 1}).status_code == 422


def test_deleting_a_book_removes_bookmarks_and_sessions(logged_in):
    from backend.models.library import Bookmark, ReadingSession
    bid = _upload(logged_in)
    logged_in.post(f"/api/books/{bid}/bookmarks", json={"page": 1})
    logged_in.put(f"/api/books/{bid}/reading-sessions/{SID}", json={"active_seconds": 5, "page": 1})
    assert logged_in.delete(f"/api/books/{bid}").status_code in (200, 204)
    with Session(logged_in.app.state.engine) as db:
        assert db.exec(select(Bookmark)).all() == [] and db.exec(select(ReadingSession)).all() == []


# ---------------------------------------------------------------- dashboard

def test_dashboard_empty_library_is_all_zero(logged_in):
    assert logged_in.get("/api/dashboard?tz=UTC").json() == {
        "continue_reading": None, "today_seconds": 0, "streak_days": 0, "in_progress": 0,
        "total_books": 0, "tracking": False, "recent": [],
    }


def test_dashboard_reflects_only_recorded_reading(logged_in):
    a, b = _upload(logged_in, marker="da"), _upload(logged_in, marker="db")
    d = logged_in.get("/api/dashboard").json()
    assert d["total_books"] == 2 and d["continue_reading"] is None and d["tracking"] is False
    assert [x["id"] for x in d["recent"]] == [b, a]
    logged_in.put(f"/api/books/{a}/progress", json={"page": 3, "revision": 0})
    logged_in.put(f"/api/books/{a}/reading-sessions/{SID}", json={"active_seconds": 20, "page": 3})
    d = logged_in.get("/api/dashboard").json()
    assert d["continue_reading"]["book"]["id"] == a and d["continue_reading"]["page"] == 3
    assert d["continue_reading"]["page_count"] == 5
    assert d["in_progress"] == 1 and d["today_seconds"] == 20 and d["tracking"] is True
    assert d["streak_days"] == 0  # under a minute of reading does not make a streak day
    logged_in.patch(f"/api/books/{a}", json={"reading_status": "completed"})
    assert logged_in.get("/api/dashboard").json()["continue_reading"] is None


def test_dashboard_rejects_unknown_time_zone(logged_in):
    assert logged_in.get("/api/dashboard?tz=Mars/Base").status_code == 422


def test_streak_counts_consecutive_local_days(logged_in):
    from datetime import datetime, timedelta
    from zoneinfo import ZoneInfo
    from backend.models.library import ReadingSession
    from backend.services import books as svc
    bid = _upload(logged_in)
    now = datetime(2026, 5, 10, 20, 0)  # 02:00 on 11 May in Dhaka (UTC+6)
    with Session(logged_in.app.state.engine) as db:
        for i, days_ago in enumerate([0, 1, 2, 4]):  # a gap before the 4-days-ago session
            t = now - timedelta(days=days_ago)
            db.add(ReadingSession(event_id=f"00000000-0000-4000-8000-00000000000{i}", book_id=bid,
                                  started_at=t, ended_at=t, active_seconds=120))
        db.commit()
        assert svc.dashboard(db, ZoneInfo("Asia/Dhaka"), now)["streak_days"] == 3
        assert svc.dashboard(db, ZoneInfo("Asia/Dhaka"), now)["today_seconds"] == 120
        # a day later with nothing read yet still shows yesterday's streak
        assert svc.dashboard(db, ZoneInfo("Asia/Dhaka"), now + timedelta(days=1))["streak_days"] == 3
        assert svc.dashboard(db, ZoneInfo("Asia/Dhaka"), now + timedelta(days=2))["streak_days"] == 0


# ---------------------------------------------------------------- device-only books (PDF stays in the browser)

SHA = "a" * 64


def _register(client, **over):
    data = {"sha256": SHA, "filename": "Deep Learning - Ian Goodfellow (2016).pdf", "size_bytes": "1234",
            "page_count": "10", **over}
    return client.post("/api/books/register", data=data,
                       files={"cover": ("c.jpg", b"\xff\xd8\xff\xe0jpegdata", "image/jpeg")} if "nocover" not in over else None)


def test_register_device_book(logged_in):
    r = _register(logged_in)
    assert r.status_code == 201, r.text
    b = r.json()
    assert b["title"] == "Deep Learning" and b["authors"] == ["Ian Goodfellow"]
    assert b["pdf"]["on_server"] is False and b["pdf"]["sha256"] == SHA and b["has_cover"] is True
    assert logged_in.get(f"/api/books/{b['id']}/cover").status_code == 200
    assert logged_in.get(f"/api/books/{b['id']}/file").status_code == 404


def test_register_duplicate_and_bad_input(logged_in):
    first = _register(logged_in).json()
    dup = _register(logged_in)
    assert dup.status_code == 409 and dup.json()["book_id"] == first["id"]
    assert _register(logged_in, sha256="xyz").status_code == 422
    assert logged_in.post("/api/books/register", data={"sha256": "b" * 64, "filename": "x.pdf", "size_bytes": "1", "page_count": "0"}).status_code == 422


def test_register_ignores_bad_cover_and_delete_is_safe(logged_in, settings):
    r = logged_in.post("/api/books/register", data={"sha256": "c" * 64, "filename": "Book.pdf", "size_bytes": "5", "page_count": "3"},
                       files={"cover": ("c.jpg", b"not a jpeg", "image/jpeg")})
    assert r.status_code == 201 and r.json()["has_cover"] is False
    assert logged_in.delete(f"/api/books/{r.json()['id']}").status_code == 204
    assert settings.books_dir.is_dir()


def test_register_requires_login(client):
    assert client.post("/api/books/register", data={"sha256": SHA, "filename": "x.pdf", "size_bytes": "1", "page_count": "1"}).status_code in (401, 403)


# ---------------------------------------------------------------- covers live in the database

def test_cover_survives_a_wiped_disk_and_is_cached_with_an_etag(logged_in):
    import shutil

    b = add(logged_in, "wipe", title="Wipe", author="A B")
    s: Settings = logged_in.app.state.settings
    shutil.rmtree(s.covers_dir); shutil.rmtree(s.books_dir)       # a host that loses its disk on restart
    r = logged_in.get(f"/api/books/{b['id']}/cover")
    assert r.status_code == 200 and r.content[:3] == b"\xff\xd8\xff"
    assert "max-age" in r.headers["cache-control"] and r.headers["etag"]
    again = logged_in.get(f"/api/books/{b['id']}/cover", headers={"If-None-Match": r.headers["etag"]})
    assert again.status_code == 304 and again.content == b""
    assert logged_in.get(f"/api/books/{b['id']}/cover", headers={"If-None-Match": '"other"'}).status_code == 200


def test_cover_saved_on_disk_before_the_change_is_moved_in_on_first_view(logged_in):
    b = _register(logged_in).json()
    s: Settings = logged_in.app.state.settings
    with Session(logged_in.app.state.engine) as db:
        db.delete(db.get(BookCover, b["id"]))                       # pretend it was an old, file-only cover
        db.commit()
    assert logged_in.get(f"/api/books/{b['id']}/cover").status_code == 404   # no file yet either
    s.covers_dir.mkdir(parents=True, exist_ok=True)
    (s.covers_dir / f"{SHA}.jpg").write_bytes(b"\xff\xd8\xff\xe0old-cover")
    assert logged_in.get(f"/api/books/{b['id']}/cover").content.endswith(b"old-cover")
    (s.covers_dir / f"{SHA}.jpg").unlink()
    assert logged_in.get(f"/api/books/{b['id']}/cover").content.endswith(b"old-cover")   # now served from the database


def test_book_without_a_cover_returns_404_and_deleting_removes_the_picture(logged_in):
    r = logged_in.post("/api/books/register", data={"sha256": "9" * 64, "filename": "N.pdf", "size_bytes": "5", "page_count": "3"})
    assert r.json()["has_cover"] is False
    assert logged_in.get(f"/api/books/{r.json()['id']}/cover").status_code == 404
    b = _register(logged_in).json()
    assert logged_in.delete(f"/api/books/{b['id']}").status_code == 204
    with Session(logged_in.app.state.engine) as db:
        assert db.exec(select(BookCover)).all() == []


# ------------------------------------------------------------------ physical books

JPEG = b"\xff\xd8\xff\xe0" + b"0" * 64


def test_physical_book_has_no_pdf_and_can_get_a_cover(logged_in):
    r = logged_in.post("/api/books/physical", json={
        "title": "Fluent Python", "authors": ["Luciano Ramalho"], "publisher": "O'Reilly",
        "edition": "2nd Edition", "category": "Python & Software Craft"})
    assert r.status_code == 201
    b = r.json()
    assert b["physical_copy"] is True and b["pdf"] is None and b["has_cover"] is False
    assert b["authors"] == ["Luciano Ramalho"] and b["category"] == "Python & Software Craft"
    assert logged_in.get(f"/api/books/{b['id']}/cover").status_code == 404

    put = logged_in.put(f"/api/books/{b['id']}/cover", files={"cover": ("c.jpg", JPEG, "image/jpeg")})
    assert put.status_code == 200 and put.json()["has_cover"] is True
    got = logged_in.get(f"/api/books/{b['id']}/cover")
    assert got.status_code == 200 and got.content == JPEG
    # a second upload replaces the first
    logged_in.put(f"/api/books/{b['id']}/cover", files={"cover": ("c.jpg", JPEG + b"1", "image/jpeg")})
    assert logged_in.get(f"/api/books/{b['id']}/cover").content == JPEG + b"1"


def test_cover_must_be_a_small_real_jpeg(logged_in):
    b = logged_in.post("/api/books/physical", json={"title": "X"}).json()
    bad = logged_in.put(f"/api/books/{b['id']}/cover", files={"cover": ("c.png", b"\x89PNG....", "image/png")})
    assert bad.status_code == 422
    big = logged_in.put(f"/api/books/{b['id']}/cover", files={"cover": ("c.jpg", JPEG + b"0" * 2_100_000, "image/jpeg")})
    assert big.status_code == 422
    assert logged_in.put("/api/books/9999/cover", files={"cover": ("c.jpg", JPEG, "image/jpeg")}).status_code == 404


def test_physical_filter_and_empty_title(logged_in):
    add(logged_in, "pdf-only", title="Digital One")
    logged_in.post("/api/books/physical", json={"title": "Paper One", "category": "AI"})
    only = logged_in.get("/api/books", params={"physical": "true"}).json()
    assert [x["title"] for x in only["items"]] == ["Paper One"]
    digital = logged_in.get("/api/books", params={"physical": "false"}).json()
    assert [x["title"] for x in digital["items"]] == ["Digital One"]
    assert logged_in.get("/api/books").json()["total"] == 2
    assert logged_in.post("/api/books/physical", json={"title": "   "}).status_code == 422


def test_deleting_a_physical_book_removes_its_cover(logged_in, ):
    b = logged_in.post("/api/books/physical", json={"title": "Gone"}).json()
    logged_in.put(f"/api/books/{b['id']}/cover", files={"cover": ("c.jpg", JPEG, "image/jpeg")})
    assert logged_in.delete(f"/api/books/{b['id']}").status_code == 204
    with Session(logged_in.app.state.engine) as db:
        assert db.exec(select(BookCover)).all() == []
