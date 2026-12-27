"""Sync between devices and the server: `pull` (what changed after N) and `push` (apply a device's changes).

Rules (see docs/LOCAL_FIRST_DESIGN.md): nothing the owner typed is silently lost.
 * A note edited on two devices: the newer edit stays, the other version is kept as a "Conflict copy".
 * Edit beats delete: a note that was trashed on one device and edited on another comes back.
 * A bookmark delete beats an older add of the same bookmark; two devices bookmarking one page keep one.
 * Book details merge field by field: a field changed on only one side is taken; a field changed on both
   keeps the value that reached the server first, and the device is told which.
Every push carries a change id; a retried push gets the original answer back."""
import json
import uuid
from datetime import UTC, datetime

from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, col, select

from backend.models.auth import utcnow
from backend.models.library import Author, Book, BookAuthor, BookFile, Bookmark, Category
from backend.models.notes import Note
from backend.models.sync import AppliedChange, ChangeLog
from backend.services import books as books_svc
from backend.services import notes as notes_svc

PULL_LIMIT = 500
BOOK_FIELDS = ("title", "authors", "publisher", "edition", "publication_year", "isbn", "description",
               "category", "difficulty", "physical_copy", "rating", "review", "reading_status")


# ---------------------------------------------------------------- helpers

def iso(dt: datetime | None) -> str | None:
    return dt.isoformat() + "Z" if dt else None


def parse_dt(value) -> datetime | None:
    if not value:
        return None
    try:
        d = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    except ValueError:
        return None
    return d.astimezone(UTC).replace(tzinfo=None) if d.tzinfo else d


def _book_by_uid(db: Session, uid: str | None) -> Book | None:
    return db.exec(select(Book).where(Book.uid == uid)).first() if uid else None


def _book_fields(db: Session, book: Book) -> dict:
    authors = books_svc.authors_for(db, [book.id]).get(book.id, [])
    category = books_svc.category_names(db, {book.category_id} if book.category_id else set()).get(book.category_id)
    return {"title": book.title, "authors": authors, "publisher": book.publisher, "edition": book.edition,
            "publication_year": book.publication_year, "isbn": book.isbn, "description": book.description,
            "category": category, "difficulty": book.difficulty, "physical_copy": book.physical_copy,
            "rating": book.rating, "review": book.review, "reading_status": book.reading_status}


# ---------------------------------------------------------------- pull

def _load(db: Session, entity: str, uid: str) -> dict | None:
    if entity == "note":
        n = db.exec(select(Note).where(Note.uid == uid)).first()
        if n is None:
            return None
        book = db.get(Book, n.book_id) if n.book_id else None
        return {"id": n.id, "title": n.title, "body": n.body, "tags": notes_svc.tags_of(db, n.id),
                "book_uid": book.uid if book else None, "book_title": n.book_title,
                "book_removed": n.book_id is None and n.book_title is not None, "page": n.page,
                "revision": n.revision, "created_at": iso(n.created_at), "updated_at": iso(n.updated_at),
                "deleted_at": iso(n.deleted_at)}
    if entity == "bookmark":
        b = db.exec(select(Bookmark).where(Bookmark.uid == uid)).first()
        if b is None:
            return None
        book = db.get(Book, b.book_id)
        return {"id": b.id, "book_uid": book.uid if book else None, "page": b.page, "label": b.label,
                "created_at": iso(b.created_at)}
    if entity == "book":
        b = _book_by_uid(db, uid)
        if b is None:
            return None
        f = books_svc.files_for(db, [b.id]).get(b.id)
        data = {"id": b.id, **_book_fields(db, b), "has_cover": bool(f and f.cover_name) or bool(books_svc.cover_ids(db, [b.id])),
                "created_at": iso(b.created_at), "updated_at": iso(b.updated_at),
                "pdf": {"sha256": f.sha256, "page_count": f.page_count, "size_bytes": f.size_bytes,
                        "original_filename": f.original_filename, "on_server": bool(f.stored_name)} if f else None}
        return data
    return None


def pull(db: Session, after: int, limit: int = PULL_LIMIT) -> dict:
    """The current state of everything that changed after `after`, once per item, oldest first."""
    rows = db.exec(select(ChangeLog).where(ChangeLog.seq > after).order_by(ChangeLog.seq).limit(limit)).all()
    latest: dict[tuple[str, str], ChangeLog] = {}
    for r in rows:
        latest.pop((r.entity, r.uid), None)   # re-insert so the order follows the latest change
        latest[(r.entity, r.uid)] = r
    changes = []
    for (entity, uid), r in latest.items():
        data = _load(db, entity, uid)
        changes.append({"seq": r.seq, "entity": entity, "uid": uid,
                        "op": "upsert" if data is not None else "delete", "data": data})
    return {"changes": changes, "cursor": rows[-1].seq if rows else after, "more": len(rows) == limit}


# ---------------------------------------------------------------- push

def push(db: Session, changes: list[dict]) -> list[dict]:
    results = []
    for ch in changes:
        done = db.get(AppliedChange, ch["change_id"])
        if done is not None:
            results.append(json.loads(done.result))
            continue
        try:
            result = _apply(db, ch)
        except (notes_svc.NoteError, books_svc.LibraryError) as e:
            db.rollback()
            result = {"status": "rejected", "reason": str(e)}
        except IntegrityError:
            db.rollback()
            result = {"status": "retry", "reason": "Another change was saved at the same moment. Try again."}
        result = {"change_id": ch["change_id"], "entity": ch["entity"], "uid": ch["uid"], **result}
        if result["status"] != "retry":   # "retry" is never remembered, so the device can send it again
            if db.get(AppliedChange, ch["change_id"]) is None:
                db.add(AppliedChange(change_id=ch["change_id"], result=json.dumps(result)))
            db.commit()
        results.append(result)
    return results


def _apply(db: Session, ch: dict) -> dict:
    entity, op = ch["entity"], ch["op"]
    if entity == "note":
        return _note_delete(db, ch) if op == "delete" else _note_upsert(db, ch)
    if entity == "bookmark":
        return _bookmark_delete(db, ch) if op == "delete" else _bookmark_upsert(db, ch)
    if entity == "book":
        if op == "delete":
            return {"status": "rejected", "reason": "Books are deleted from the Library page."}
        return _book_upsert(db, ch)
    return {"status": "rejected", "reason": "Unknown item type."}


# ---- notes

def _place(db: Session, data: dict) -> tuple[Book | None, int | None]:
    book = _book_by_uid(db, data.get("book_uid"))
    page = data.get("page")
    if page is not None and (not isinstance(page, int) or page < 1):
        raise notes_svc.InvalidNote("The page number is not valid.")
    if book is not None:
        notes_svc._check_place(db, book.id, page)
    return book, page


def _note_state(db: Session, n: Note) -> dict:
    return {"title": n.title, "body": n.body, "tags": notes_svc.tags_of(db, n.id), "book_id": n.book_id,
            "page": n.page, "deleted": n.deleted_at is not None}


def _write_note(db: Session, note: Note, title, body, names, book, page, deleted_at, book_title) -> None:
    note.title, note.body = title, body
    note.book_id, note.page = (book.id if book else None), page
    note.book_title = book.title if book else book_title
    note.deleted_at = deleted_at
    db.add(note)
    db.flush()
    notes_svc._set_tags(db, note, names)


def _note_upsert(db: Session, ch: dict) -> dict:
    d = ch.get("data") or {}
    body = d.get("body", "")
    if not isinstance(body, str) or len(body) > 100_000:
        raise notes_svc.InvalidNote("The note text is too long.")
    title = (d.get("title") or "").strip()[:200] or None
    names = notes_svc.normalize_tags(d.get("tags") or [])
    book, page = _place(db, d)
    book_title = (d.get("book_title") or None) if book is None else None
    incoming_deleted = parse_dt(d.get("deleted_at"))
    incoming_updated = parse_dt(d.get("updated_at")) or utcnow()
    note = db.exec(select(Note).where(Note.uid == ch["uid"])).first()

    if note is None:
        note = Note(uid=ch["uid"], origin="user", revision=1,
                    created_at=parse_dt(d.get("created_at")) or utcnow(), updated_at=incoming_updated)
        _write_note(db, note, title, body, names, book, page, incoming_deleted, book_title)
        notes_svc._event(db, note.id, "created")
        db.flush()
        return {"status": "applied", "id": note.id, "revision": 1}

    same = (_note_state(db, note) == {"title": title, "body": body, "tags": sorted(names),
                                      "book_id": book.id if book else None, "page": page,
                                      "deleted": incoming_deleted is not None})
    if same:
        return {"status": "applied", "id": note.id, "revision": note.revision}

    stale = ch.get("base_revision", 0) != note.revision
    if not stale:
        _write_note(db, note, title, body, names, book, page, incoming_deleted,
                    book_title if book is None else None)
        note.revision += 1
        note.updated_at = utcnow()
        notes_svc._event(db, note.id, "edited")
        db.flush()
        return {"status": "applied", "id": note.id, "revision": note.revision}

    # Someone else changed this note since this device last saw it.
    if incoming_deleted is not None:   # edit beats delete: a trash request never overrides a newer edit
        return {"status": "conflict", "resolution": "kept_server", "id": note.id, "revision": note.revision}
    if note.deleted_at is not None:    # trashed elsewhere, edited here: the edit wins and the note returns
        _write_note(db, note, title, body, names, book, page, None, None)
        note.revision += 1
        note.updated_at = utcnow()
        notes_svc._event(db, note.id, "restored")
        db.flush()
        return {"status": "conflict", "resolution": "restored", "id": note.id, "revision": note.revision}

    if incoming_updated > note.updated_at:   # the pushed edit is newer: it becomes the note, the old text is kept
        copy_of = _note_snapshot(db, note)
        _write_note(db, note, title, body, names, book, page, None, book_title if book is None else None)
        note.revision += 1
        note.updated_at = utcnow()
        notes_svc._event(db, note.id, "edited")
        resolution = "pushed_won"
    else:                                     # the server's version is newer: the pushed text is kept as a copy
        copy_of = {"title": title, "body": body, "tags": names, "book": book, "page": page,
                   "book_title": book_title}
        resolution = "server_won"
    copy = _make_conflict_copy(db, copy_of)
    db.flush()
    return {"status": "conflict", "resolution": resolution, "id": note.id, "revision": note.revision,
            "copy_uid": copy.uid}


def _note_snapshot(db: Session, n: Note) -> dict:
    return {"title": n.title, "body": n.body, "tags": notes_svc.tags_of(db, n.id),
            "book": db.get(Book, n.book_id) if n.book_id else None, "page": n.page, "book_title": n.book_title}


def _make_conflict_copy(db: Session, snap: dict) -> Note:
    label = snap["title"] or (snap["body"].strip().splitlines() or ["note"])[0]
    copy = Note(uid=str(uuid.uuid4()), origin="user", revision=1)
    _write_note(db, copy, f"Conflict copy: {label}"[:200], snap["body"], snap["tags"], snap["book"],
                snap["page"], None, snap["book_title"])
    notes_svc._event(db, copy.id, "created")
    return copy


def _note_delete(db: Session, ch: dict) -> dict:
    note = db.exec(select(Note).where(Note.uid == ch["uid"])).first()
    if note is None:
        return {"status": "applied"}
    if note.deleted_at is None:   # restored or never trashed here: erasing is the weaker action, so it loses
        return {"status": "conflict", "resolution": "kept_server", "id": note.id, "revision": note.revision}
    notes_svc._erase(db, note)
    db.flush()
    return {"status": "applied"}


# ---- bookmarks

def _bookmark_upsert(db: Session, ch: dict) -> dict:
    d = ch.get("data") or {}
    mine = db.exec(select(Bookmark).where(Bookmark.uid == ch["uid"])).first()
    label = (d.get("label") or "").strip()[:120] or None
    if mine is not None:
        if label != mine.label:
            mine.label = label
            db.add(mine)
            db.flush()
        return {"status": "applied"}
    erased = db.exec(select(ChangeLog).where(ChangeLog.entity == "bookmark", ChangeLog.uid == ch["uid"],
                                             ChangeLog.op == "delete")).first()
    if erased is not None:   # a delete beats an older add of the same bookmark
        return {"status": "applied", "ignored": "deleted"}
    book = _book_by_uid(db, d.get("book_uid"))
    if book is None:
        return {"status": "rejected", "reason": "That book is no longer in the library."}
    page = d.get("page")
    count = books_svc._page_count(db, book)
    if not isinstance(page, int) or not 1 <= page <= count:
        raise books_svc.PageOutOfRange(f"Page must be between 1 and {count}.")
    twin = db.exec(select(Bookmark).where(Bookmark.book_id == book.id, Bookmark.page == page)).first()
    if twin is not None:     # two devices bookmarked the same page: one bookmark is kept
        return {"status": "applied", "alias_of": twin.uid}
    db.add(Bookmark(uid=ch["uid"], book_id=book.id, page=page, label=label,
                    created_at=parse_dt(d.get("created_at")) or utcnow()))
    db.flush()
    return {"status": "applied"}


def _bookmark_delete(db: Session, ch: dict) -> dict:
    row = db.exec(select(Bookmark).where(Bookmark.uid == ch["uid"])).first()
    if row is not None:
        db.delete(row)
        db.flush()
    return {"status": "applied"}


# ---- book details

def _book_upsert(db: Session, ch: dict) -> dict:
    book = _book_by_uid(db, ch["uid"])
    if book is None:
        return {"status": "rejected", "reason": "That book is not in the library."}
    from pydantic import ValidationError

    from backend.api.books import BookUpdate  # the edit rules live with the API model; reuse them as they are

    base = ch.get("base") or {}
    raw = {k: v for k, v in (ch.get("data") or {}).items() if k in BOOK_FIELDS}
    try:
        data = BookUpdate.model_validate(raw).model_dump(exclude_unset=True)
    except ValidationError as e:
        return {"status": "rejected", "reason": e.errors()[0]["msg"]}
    for key in ("publisher", "edition", "description", "review"):
        if key in data and isinstance(data[key], str) and not data[key].strip():
            data[key] = None
    if any(k in data and data[k] is None for k in ("title", "reading_status", "physical_copy")):
        return {"status": "rejected", "reason": "That value cannot be empty."}
    current = _book_fields(db, book)
    apply: dict = {}
    kept: dict = {}
    for field in BOOK_FIELDS:
        if field not in data:
            continue
        new = data[field]
        if current[field] == new:
            continue
        if field in base and current[field] != base[field]:
            kept[field] = current[field]   # changed on both sides: the value that arrived first stays
        else:
            apply[field] = new
    if apply:
        books_svc.update_book(db, book, dict(apply))
    if kept:
        return {"status": "conflict", "resolution": "merged", "kept_server": kept}
    return {"status": "applied"}
