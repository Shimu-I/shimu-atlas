from datetime import timedelta

from sqlmodel import Session, select

from backend.models.auth import utcnow
from backend.models.notes import Note, NoteEvent, Tag
from backend.tests.pdfs import make_pdf


def _book(c, pages=5, marker="n"):
    r = c.post("/api/books/upload", files={"file": ("b.pdf", make_pdf(pages=pages, marker=marker), "application/pdf")})
    assert r.status_code == 201
    return r.json()["id"]


def _note(c, **kw):
    r = c.post("/api/notes", json=kw)
    assert r.status_code == 201, r.text
    return r.json()


def test_notes_need_sign_in(client):
    assert client.get("/api/notes").status_code == 401


def test_create_standalone_note_and_read_it_back(logged_in):
    n = _note(logged_in, title="  Idea  ", body="# Hello\n\nbody", tags=["ML", " ml ", "Deep  Learning"])
    assert n["title"] == "Idea" and n["origin"] == "user" and n["revision"] == 1
    assert n["tags"] == ["deep learning", "ml"]           # lower-cased, de-duplicated, sorted
    assert n["book_id"] is None and n["page"] is None and n["book_removed"] is False
    assert logged_in.get(f"/api/notes/{n['id']}").json() == n
    assert logged_in.get("/api/notes").json()["total"] == 1


def test_note_about_a_book_page(logged_in):
    bid = _book(logged_in, pages=5)
    n = _note(logged_in, body="x", book_id=bid, page=3)
    assert n["book_id"] == bid and n["page"] == 3 and n["book_title"]
    assert logged_in.post("/api/notes", json={"body": "x", "book_id": bid, "page": 6}).status_code == 422  # only 5 pages
    assert logged_in.post("/api/notes", json={"body": "x", "page": 2}).status_code == 422                 # page needs a book
    assert logged_in.post("/api/notes", json={"body": "x", "book_id": 999}).status_code == 422
    assert logged_in.post("/api/notes", json={"body": "x", "page": 0}).status_code == 422


def test_invalid_input_is_refused(logged_in):
    assert logged_in.post("/api/notes", json={"body": "x" * 100_001}).status_code == 422
    assert logged_in.post("/api/notes", json={"tags": ["a,b"]}).status_code == 422
    assert logged_in.post("/api/notes", json={"tags": [f"t{i}" for i in range(21)]}).status_code == 422
    assert logged_in.post("/api/notes", json={"origin": "ai_generated"}).status_code == 422  # you cannot forge AI notes


def test_edit_needs_the_current_revision_and_conflicts_return_the_newer_copy(logged_in):
    n = _note(logged_in, body="v1")
    r = logged_in.patch(f"/api/notes/{n['id']}", json={"revision": 1, "body": "v2"})
    assert r.status_code == 200 and r.json()["revision"] == 2 and r.json()["body"] == "v2"
    stale = logged_in.patch(f"/api/notes/{n['id']}", json={"revision": 1, "body": "from the phone"})
    assert stale.status_code == 409
    assert stale.json()["current"]["body"] == "v2" and stale.json()["current"]["revision"] == 2
    assert logged_in.get(f"/api/notes/{n['id']}").json()["body"] == "v2"   # the stale save changed nothing


def test_patch_changes_only_what_is_sent(logged_in):
    bid = _book(logged_in)
    n = _note(logged_in, title="T", body="B", book_id=bid, page=2, tags=["a"])
    r = logged_in.patch(f"/api/notes/{n['id']}", json={"revision": 1, "body": "B2"}).json()
    assert (r["title"], r["body"], r["book_id"], r["page"], r["tags"]) == ("T", "B2", bid, 2, ["a"])
    r = logged_in.patch(f"/api/notes/{n['id']}", json={"revision": 2, "title": None}).json()
    assert r["title"] is None and r["body"] == "B2"
    r = logged_in.patch(f"/api/notes/{n['id']}", json={"revision": 3, "book_id": None}).json()
    assert r["book_id"] is None and r["page"] is None and r["book_title"] is None
    assert logged_in.patch(f"/api/notes/{n['id']}", json={"revision": 4, "body": None}).status_code == 422
    assert logged_in.patch(f"/api/notes/{n['id']}", json={"revision": 4, "oops": 1}).status_code == 422


def test_tags_are_shared_counted_and_tidied(logged_in):
    a = _note(logged_in, body="1", tags=["ml", "nlp"])
    _note(logged_in, body="2", tags=["ML"])
    assert logged_in.get("/api/tags").json() == [{"name": "ml", "count": 2}, {"name": "nlp", "count": 1}]
    assert logged_in.get("/api/notes?tag=NLP").json()["total"] == 1
    logged_in.patch(f"/api/notes/{a['id']}", json={"revision": 1, "tags": ["ml"]})
    assert [t["name"] for t in logged_in.get("/api/tags").json()] == ["ml"]   # unused "nlp" disappears


def test_search_and_filters(logged_in):
    bid = _book(logged_in)
    _note(logged_in, title="Gradient descent", body="learning rate matters", book_id=bid, page=1)
    _note(logged_in, body="Attention is all you need", tags=["nlp"])
    assert logged_in.get("/api/notes?q=GRADIENT").json()["total"] == 1                 # case-insensitive, title
    assert logged_in.get("/api/notes?q=rate learning").json()["total"] == 1            # every word, any order
    assert logged_in.get("/api/notes?q=attention+descent").json()["total"] == 0
    assert logged_in.get(f"/api/notes?book_id={bid}").json()["total"] == 1
    assert logged_in.get("/api/notes?q=%25").json()["total"] == 0                       # "%" is plain text, not a wildcard
    assert logged_in.get("/api/notes?q=_").json()["total"] == 0
    _note(logged_in, body="100% sure, snake_case")
    assert logged_in.get("/api/notes?q=100%25").json()["total"] == 1
    assert logged_in.get("/api/notes?q=snake_case").json()["total"] == 1
    r = logged_in.get("/api/notes").json()
    assert [n["body"] for n in r["items"]][0].startswith("100%")                        # newest edit first


def test_trash_restore_and_permanent_delete(logged_in):
    n = _note(logged_in, body="keep me", tags=["t"])
    assert logged_in.delete(f"/api/notes/{n['id']}").status_code == 204
    assert logged_in.get("/api/notes").json()["total"] == 0
    assert logged_in.get("/api/notes?trash=true").json()["total"] == 1
    assert logged_in.get("/api/tags").json() == []                                       # trashed notes do not count
    assert logged_in.patch(f"/api/notes/{n['id']}", json={"revision": 1, "body": "x"}).status_code == 422
    r = logged_in.post(f"/api/notes/{n['id']}/restore").json()
    assert r["deleted_at"] is None and r["revision"] == 2 and r["body"] == "keep me"
    assert logged_in.delete(f"/api/notes/{n['id']}?permanent=true").status_code == 422   # must be in the trash first
    logged_in.delete(f"/api/notes/{n['id']}")
    assert logged_in.delete(f"/api/notes/{n['id']}?permanent=true").status_code == 204
    assert logged_in.get(f"/api/notes/{n['id']}").status_code == 404
    assert logged_in.get("/api/tags").json() == []


def test_trash_is_emptied_after_30_days_only(logged_in):
    old, fresh = _note(logged_in, body="old"), _note(logged_in, body="fresh")
    for n in (old, fresh):
        logged_in.delete(f"/api/notes/{n['id']}")
    with Session(logged_in.app.state.engine) as db:
        db.get(Note, old["id"]).deleted_at = utcnow() - timedelta(days=31)
        db.get(Note, fresh["id"]).deleted_at = utcnow() - timedelta(days=29)
        db.commit()
    r = logged_in.get("/api/notes?trash=true").json()
    assert [n["id"] for n in r["items"]] == [fresh["id"]]


def test_deleting_a_book_keeps_its_notes_with_the_old_title(logged_in):
    bid = _book(logged_in, pages=5)
    title = logged_in.get(f"/api/books/{bid}").json()["title"]
    n = _note(logged_in, body="important", book_id=bid, page=4)
    assert logged_in.delete(f"/api/books/{bid}").status_code == 204
    kept = logged_in.get(f"/api/notes/{n['id']}").json()
    assert kept["body"] == "important" and kept["book_id"] is None and kept["book_removed"] is True
    assert kept["book_title"] == title and kept["page"] == 4
    # and it can still be edited
    r = logged_in.patch(f"/api/notes/{n['id']}", json={"revision": 1, "body": "still editable"})
    assert r.status_code == 200 and r.json()["book_title"] == title and r.json()["page"] == 4


def test_note_events_are_recorded_for_analytics(logged_in):
    n = _note(logged_in, body="a")
    logged_in.patch(f"/api/notes/{n['id']}", json={"revision": 1, "body": "b"})
    logged_in.delete(f"/api/notes/{n['id']}")
    logged_in.post(f"/api/notes/{n['id']}/restore")
    logged_in.delete(f"/api/notes/{n['id']}")
    logged_in.delete(f"/api/notes/{n['id']}?permanent=true")
    with Session(logged_in.app.state.engine) as db:
        kinds = [e.kind for e in db.exec(select(NoteEvent).where(NoteEvent.note_id == n["id"]).order_by(NoteEvent.id)).all()]
    assert kinds == ["created", "edited", "deleted", "restored", "deleted"]   # history outlives the erased note
    with Session(logged_in.app.state.engine) as db:
        assert db.exec(select(Tag)).all() == []
