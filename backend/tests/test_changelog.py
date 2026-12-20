from sqlmodel import Session, select

from backend.models.library import Book, Bookmark
from backend.models.sync import ChangeLog
from backend.tests.conftest import CREDS  # noqa: F401


def log(client):
    with Session(client.app.state.engine) as db:
        return [(c.entity, c.uid, c.op) for c in db.exec(select(ChangeLog).order_by(ChangeLog.seq)).all()]


def make_book(client):
    r = client.post("/api/books/register", data={"sha256": "d" * 64, "filename": "A - B.pdf", "size_bytes": "9", "page_count": "5"})
    assert r.status_code == 201
    return r.json()["id"]


def uid_of(client, model, id_):
    with Session(client.app.state.engine) as db:
        return db.get(model, id_).uid


def test_every_item_gets_a_unique_uid(logged_in):
    a = make_book(logged_in)
    uid = uid_of(logged_in, Book, a)
    assert len(uid) == 36


def test_create_edit_delete_are_logged_in_order(logged_in):
    bid = make_book(logged_in)
    uid = uid_of(logged_in, Book, bid)
    logged_in.patch(f"/api/books/{bid}", json={"title": "New title"})
    logged_in.delete(f"/api/books/{bid}")
    ops = [(e, o) for e, u, o in log(logged_in) if u == uid]
    assert ops == [("book", "upsert"), ("book", "upsert"), ("book", "delete")]


def test_notes_and_bookmarks_are_logged(logged_in):
    bid = make_book(logged_in)
    n = logged_in.post("/api/notes", json={"title": "t", "body": "hello", "tags": ["x"]}).json()
    logged_in.patch(f"/api/notes/{n['id']}", json={"body": "hello2", "revision": n["revision"]})
    logged_in.delete(f"/api/notes/{n['id']}")           # trash is an edit, not a delete
    logged_in.post(f"/api/books/{bid}/bookmarks", json={"page": 2})
    entries = log(logged_in)
    assert [o for e, _, o in entries if e == "note"] == ["upsert", "upsert", "upsert"]
    assert [o for e, _, o in entries if e == "bookmark"] == ["upsert"]


def test_deleting_a_book_logs_the_note_that_lost_its_book(logged_in):
    bid = make_book(logged_in)
    n = logged_in.post("/api/notes", json={"body": "x", "book_id": bid, "page": 1}).json()
    before = len([1 for e, *_ in log(logged_in) if e == "note"])
    logged_in.delete(f"/api/books/{bid}")
    assert len([1 for e, *_ in log(logged_in) if e == "note"]) == before + 1


def test_rolled_back_changes_leave_no_log(client):
    with Session(client.app.state.engine) as db:
        db.add(Book(title="Ghost"))
        db.flush()
        db.rollback()
    assert log(client) == []


def test_unchanged_reads_do_not_log(logged_in):
    bid = make_book(logged_in)
    n = len(log(logged_in))
    logged_in.get(f"/api/books/{bid}")
    logged_in.get("/api/books")
    assert len(log(logged_in)) == n
