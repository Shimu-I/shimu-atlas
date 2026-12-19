"""Notes: create, edit (with a revision check), trash and restore, tags, search.

Notes are the owner's own writing (origin "user"). Nothing here calls any AI."""
from datetime import timedelta

from sqlalchemy import func, or_
from sqlmodel import Session, col, select

from backend.models.auth import utcnow
from backend.models.library import Book, BookFile
from backend.models.notes import Note, NoteEvent, NoteTag, Tag

TRASH_DAYS = 30
MAX_TAGS = 20


class NoteError(Exception):
    """Base class for problems the API turns into a clear message."""


class NoteNotFound(NoteError):
    pass


class NoteConflict(NoteError):
    """The note was saved elsewhere since this copy was loaded; carries the current note."""

    def __init__(self, current: Note):
        super().__init__("This note was changed on another device.")
        self.current = current


class InvalidNote(NoteError):
    pass


def normalize_tags(tags: list[str]) -> list[str]:
    out: list[str] = []
    for raw in tags:
        t = " ".join(raw.strip().lower().split())
        if not t:
            continue
        if len(t) > 40 or "," in t:
            raise InvalidNote("A tag can be at most 40 characters and cannot contain a comma.")
        if t not in out:
            out.append(t)
    if len(out) > MAX_TAGS:
        raise InvalidNote(f"A note can have at most {MAX_TAGS} tags.")
    return out


def _event(db: Session, note_id: int, kind: str) -> None:
    db.add(NoteEvent(note_id=note_id, kind=kind))


def _check_place(db: Session, book_id: int | None, page: int | None) -> Book | None:
    if book_id is None:
        if page is not None:
            raise InvalidNote("A page number needs a book.")
        return None
    book = db.get(Book, book_id)
    if book is None:
        raise InvalidNote("That book does not exist.")
    if page is not None:
        file = db.exec(select(BookFile).where(BookFile.book_id == book_id)).first()
        if file and file.page_count and page > file.page_count:
            raise InvalidNote(f"This book has only {file.page_count} pages.")
    return book


def tags_of(db: Session, note_id: int) -> list[str]:
    rows = db.exec(select(Tag.name).join(NoteTag, NoteTag.tag_id == Tag.id).where(NoteTag.note_id == note_id)).all()
    return sorted(rows)


def _set_tags(db: Session, note: Note, names: list[str]) -> None:
    for link in db.exec(select(NoteTag).where(NoteTag.note_id == note.id)).all():
        db.delete(link)
    db.flush()
    for name in names:
        tag = db.exec(select(Tag).where(Tag.name == name)).first()
        if tag is None:
            tag = Tag(name=name)
            db.add(tag)
            db.flush()
        db.add(NoteTag(note_id=note.id, tag_id=tag.id))
    db.flush()


def _tidy_tags(db: Session) -> None:
    used = select(NoteTag.tag_id)
    for t in db.exec(select(Tag).where(~col(Tag.id).in_(used))).all():
        db.delete(t)


def create(db: Session, *, title: str | None, body: str, book_id: int | None, page: int | None, tags: list[str]) -> Note:
    names = normalize_tags(tags)
    book = _check_place(db, book_id, page)
    note = Note(title=(title or "").strip() or None, body=body, book_id=book_id, page=page,
                book_title=book.title if book else None)
    db.add(note)
    db.flush()
    _set_tags(db, note, names)
    _event(db, note.id, "created")
    db.commit()
    db.refresh(note)
    return note


def get(db: Session, note_id: int) -> Note:
    note = db.get(Note, note_id)
    if note is None:
        raise NoteNotFound("Note not found.")
    return note


def update(db: Session, note_id: int, revision: int, changes: dict) -> Note:
    """`changes` holds only the fields the client sent. A stale `revision` is refused, never merged."""
    note = get(db, note_id)
    if note.deleted_at is not None:
        raise InvalidNote("This note is in the trash. Restore it first.")
    if revision != note.revision:
        raise NoteConflict(note)
    names = normalize_tags(changes["tags"]) if "tags" in changes else None
    if "book_id" in changes or "page" in changes:
        book_id = changes.get("book_id", note.book_id)
        page = changes.get("page", note.page)
        if "book_id" in changes and book_id is None and "page" not in changes:
            page = None  # moving a note off its book also clears the page
        book = _check_place(db, book_id, page)
        if book_id != note.book_id:
            note.book_title = book.title if book else None
        note.book_id, note.page = book_id, page
    # (Editing only text leaves the place alone, so a note whose book was deleted keeps its old title and page.)
    if "title" in changes:
        note.title = (changes["title"] or "").strip() or None
    if "body" in changes:
        note.body = changes["body"]
    if names is not None:
        _set_tags(db, note, names)
        _tidy_tags(db)
    note.revision += 1
    note.updated_at = utcnow()
    _event(db, note.id, "edited")
    db.commit()
    db.refresh(note)
    return note


def trash(db: Session, note_id: int) -> None:
    note = get(db, note_id)
    if note.deleted_at is None:
        note.deleted_at = utcnow()
        _event(db, note.id, "deleted")
        db.commit()


def restore(db: Session, note_id: int) -> Note:
    note = get(db, note_id)
    if note.deleted_at is not None:
        note.deleted_at = None
        note.revision += 1
        _event(db, note.id, "restored")
        db.commit()
        db.refresh(note)
    return note


def purge(db: Session, note_id: int) -> None:
    """Permanent delete. Only a note that is already in the trash can be erased."""
    note = get(db, note_id)
    if note.deleted_at is None:
        raise InvalidNote("Move the note to the trash first.")
    _erase(db, note)
    db.commit()


def _erase(db: Session, note: Note) -> None:
    for link in db.exec(select(NoteTag).where(NoteTag.note_id == note.id)).all():
        db.delete(link)
    db.flush()
    db.delete(note)
    db.flush()
    _tidy_tags(db)


def purge_expired(db: Session) -> int:
    cutoff = utcnow() - timedelta(days=TRASH_DAYS)
    old = db.exec(select(Note).where(col(Note.deleted_at).is_not(None), Note.deleted_at < cutoff)).all()
    for n in old:
        _erase(db, n)
    if old:
        db.commit()
    return len(old)


def search(db: Session, *, q: str, book_id: int | None, tag: str | None, in_trash: bool, offset: int, limit: int):
    stmt = select(Note).where(col(Note.deleted_at).is_not(None) if in_trash else col(Note.deleted_at).is_(None))
    if book_id is not None:
        stmt = stmt.where(Note.book_id == book_id)
    if tag:
        stmt = stmt.where(col(Note.id).in_(
            select(NoteTag.note_id).join(Tag, Tag.id == NoteTag.tag_id).where(Tag.name == tag.strip().lower())))
    for word in q.split():
        escaped = word.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")  # search text is never a wildcard
        like = f"%{escaped}%"
        stmt = stmt.where(or_(col(Note.title).ilike(like, escape="\\"), col(Note.body).ilike(like, escape="\\")))
    total = db.exec(select(func.count()).select_from(stmt.subquery())).one()
    rows = db.exec(stmt.order_by(col(Note.updated_at).desc(), col(Note.id).desc()).offset(offset).limit(limit)).all()
    return rows, int(total)


def tag_counts(db: Session) -> list[tuple[str, int]]:
    rows = db.exec(
        select(Tag.name, func.count(NoteTag.note_id))
        .join(NoteTag, NoteTag.tag_id == Tag.id).join(Note, Note.id == NoteTag.note_id)
        .where(col(Note.deleted_at).is_(None)).group_by(Tag.name).order_by(Tag.name)
    ).all()
    return [(n, int(c)) for n, c in rows]


def detach_book(db: Session, book_id: int) -> None:
    """A deleted book leaves its notes behind: they keep the remembered title but lose the link."""
    for n in db.exec(select(Note).where(Note.book_id == book_id)).all():
        n.book_id = None  # book_title and page stay as context
