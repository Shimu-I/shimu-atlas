import hashlib
import re
import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pymupdf
from fastapi import UploadFile
from sqlalchemy import func, or_
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session, select

from backend.config import Settings
from backend.models.auth import utcnow
from backend.services import notes as notes_service
from backend.models.library import (
    Author,
    Book,
    BookAuthor,
    BookCover,
    BookFile,
    Bookmark,
    Category,
    ReadingProgress,
    ReadingSession,
    StatusEvent,
)

CHUNK = 1024 * 1024
COVER_WIDTH_PX = 360


class LibraryError(Exception):
    """Base class: the message is safe to show to the user."""


class InvalidPdf(LibraryError):
    pass


class FileTooLarge(LibraryError):
    pass


class DuplicateBook(LibraryError):
    def __init__(self, book_id: int, title: str):
        super().__init__(f"This PDF is already in your library as “{title}”.")
        self.book_id = book_id


@dataclass
class PdfInfo:
    page_count: int
    title: str | None
    author: str | None
    cover_jpeg: bytes | None


# ---------------------------------------------------------------- PDF inspection

def inspect_pdf(path: Path) -> PdfInfo:
    try:
        doc = pymupdf.open(path)
    except Exception as exc:  # corrupt or not really a PDF
        raise InvalidPdf("This PDF could not be read. It may be damaged.") from exc
    with doc:
        if doc.needs_pass or doc.is_encrypted:
            raise InvalidPdf("Password-protected PDFs are not supported.")
        if doc.page_count < 1:
            raise InvalidPdf("This PDF has no pages.")
        meta = doc.metadata or {}
        cover = None
        try:
            page = doc.load_page(0)
            zoom = min(max(COVER_WIDTH_PX / max(page.rect.width, 1), 0.1), 4)
            pix = page.get_pixmap(matrix=pymupdf.Matrix(zoom, zoom), alpha=False)
            cover = pix.tobytes("jpeg", jpg_quality=80)
        except Exception:
            cover = None  # a missing cover must never block adding the book
        return PdfInfo(doc.page_count, meta.get("title"), meta.get("author"), cover)


_JUNK_TITLE = re.compile(r"(\.(pdf|docx?|indd|tex|qxd)$)|^(microsoft word|untitled)", re.I)
# Download-site prefixes that end up in file names and sometimes in embedded titles.
_SITE_PREFIX = re.compile(
    r"^\W*(oceanofpdf|z-?library|zlib|libgen|pdfdrive|ebook3000|vdoc)(\.(com|org|net|pub|is))?\W*",
    re.I,
)
_TRAILING_YEAR = re.compile(r"\s*[\(\[]\s*(19|20)\d{2}\s*[\)\]]\s*$")


def _strip_site(text: str) -> str:
    return _SITE_PREFIX.sub("", text).strip()


def title_author_from_filename(filename: str) -> tuple[str, str | None]:
    """'Deep Learning - Ian Goodfellow (2016).pdf' -> ('Deep Learning', 'Ian Goodfellow').

    The owner's convention is 'Title - Author'. If the part after the last ' - ' does not look
    like a person's name (more than 6 words or contains digits), nothing is split and the whole
    cleaned name stays as the title, so a wrong guess is never invented.
    """
    stem = re.sub(r"_+", " ", Path(filename).stem)
    stem = _strip_site(re.sub(r"\s+", " ", stem).strip())
    stem = _TRAILING_YEAR.sub("", stem).strip()
    if " - " in stem:
        title, author = (x.strip() for x in stem.rsplit(" - ", 1))
        if title and author and len(author.split()) <= 6 and not re.search(r"\d", author):
            return title[:300], author[:200]
    return (stem or "Untitled")[:300], None


def clean_title(meta_title: str | None, filename: str) -> str:
    t = _strip_site((meta_title or "").strip())
    if len(t) >= 3 and not _JUNK_TITLE.search(t):
        return t[:300]
    return title_author_from_filename(filename)[0]


def split_authors(raw: str | None) -> list[str]:
    if not raw:
        return []
    out: list[str] = []
    for part in re.split(r";|\band\b|&", raw):
        name = part.strip()
        if name and len(name) <= 200 and name not in out:
            out.append(name)
    return out[:10]


# ---------------------------------------------------------------- upload

def save_upload(db: Session, settings: Settings, upload: UploadFile) -> Book:
    settings.ensure_dirs()
    limit = settings.max_upload_mb * 1024 * 1024
    tmp = settings.books_dir / f".upload-{secrets.token_hex(8)}.tmp"
    final: Path | None = None
    try:
        digest = hashlib.sha256()
        size = 0
        with tmp.open("wb") as out:
            head = upload.file.read(5)
            if head != b"%PDF-":
                raise InvalidPdf("That file is not a PDF.")
            digest.update(head)
            out.write(head)
            size = len(head)
            while chunk := upload.file.read(CHUNK):
                size += len(chunk)
                if size > limit:
                    raise FileTooLarge(f"This file is larger than the {settings.max_upload_mb} MB limit.")
                digest.update(chunk)
                out.write(chunk)

        sha = digest.hexdigest()
        existing = db.exec(select(BookFile).where(BookFile.sha256 == sha)).first()
        if existing:
            book = db.get(Book, existing.book_id)
            raise DuplicateBook(existing.book_id, book.title if book else "an existing book")

        info = inspect_pdf(tmp)
        final = settings.books_dir / f"{sha}.pdf"
        tmp.replace(final)
        cover_name = f"{sha}.jpg" if info.cover_jpeg else None   # marks "has a cover"; the picture is in the database

        filename = (upload.filename or "book.pdf")[-255:]
        book = Book(title=clean_title(info.title, filename))
        authors = split_authors(info.author)
        if not authors and (not info.title or book.title == title_author_from_filename(filename)[0]):
            # No author inside the PDF: fall back to the file name, only when the title came from it too.
            guessed = title_author_from_filename(filename)[1]
            authors = [guessed] if guessed else []
        db.add(book)
        db.flush()
        db.add(BookFile(book_id=book.id, sha256=sha, original_filename=filename, size_bytes=size,
                        page_count=info.page_count, stored_name=f"{sha}.pdf", cover_name=cover_name))
        if info.cover_jpeg:
            db.add(BookCover(book_id=book.id, content=info.cover_jpeg))
        _set_authors(db, book, authors)
        db.commit()
        db.refresh(book)
        return book
    except IntegrityError:
        db.rollback()
        # Two uploads of the same file at once: the database's unique fingerprint lets exactly one win.
        # The files on disk belong to the winner, so they must not be deleted here.
        winner = db.exec(select(BookFile).where(BookFile.sha256 == sha)).first() if "sha" in locals() else None
        if winner:
            book = db.get(Book, winner.book_id)
            raise DuplicateBook(winner.book_id, book.title if book else "an existing book") from None
        if final is not None:
            final.unlink(missing_ok=True)
        raise
    except Exception:
        db.rollback()
        # A failed add must not leave an orphan file behind.
        if final is not None:
            final.unlink(missing_ok=True)
        raise
    finally:
        tmp.unlink(missing_ok=True)


def register_device_book(db: Session, settings: Settings, *, sha256: str, filename: str, size_bytes: int,
                         page_count: int, meta_title: str | None, meta_author: str | None,
                         cover_jpeg: bytes | None) -> Book:
    """Add a book whose PDF stays on the owner's device. The server keeps only the fingerprint,
    the details read by the browser and a small cover. `stored_name` stays empty: no file here."""
    if not re.fullmatch(r"[0-9a-f]{64}", sha256):
        raise InvalidPdf("The file fingerprint is not valid.")
    if page_count < 1 or size_bytes < 1:
        raise InvalidPdf("This PDF has no pages.")
    existing = db.exec(select(BookFile).where(BookFile.sha256 == sha256)).first()
    if existing:
        book = db.get(Book, existing.book_id)
        raise DuplicateBook(existing.book_id, book.title if book else "an existing book")
    if cover_jpeg is not None and (len(cover_jpeg) > 2 * 1024 * 1024 or not cover_jpeg.startswith(b"\xff\xd8")):
        cover_jpeg = None  # only a real, small JPEG is accepted; a bad cover never blocks adding
    filename = (filename or "book.pdf")[-255:]
    try:
        cover_name = f"{sha256}.jpg" if cover_jpeg else None   # marks "has a cover"; the picture is in the database
        book = Book(title=clean_title(meta_title, filename))
        authors = split_authors(meta_author)
        if not authors and (not meta_title or book.title == title_author_from_filename(filename)[0]):
            guessed = title_author_from_filename(filename)[1]
            authors = [guessed] if guessed else []
        db.add(book)
        db.flush()
        db.add(BookFile(book_id=book.id, sha256=sha256, original_filename=filename, size_bytes=size_bytes,
                        page_count=page_count, stored_name="", cover_name=cover_name))
        if cover_jpeg:
            db.add(BookCover(book_id=book.id, content=cover_jpeg))
        _set_authors(db, book, authors)
        db.commit()
        db.refresh(book)
        return book
    except IntegrityError:
        db.rollback()
        winner = db.exec(select(BookFile).where(BookFile.sha256 == sha256)).first()
        if winner:
            b = db.get(Book, winner.book_id)
            raise DuplicateBook(winner.book_id, b.title if b else "an existing book") from None
        raise
    except Exception:
        db.rollback()
        raise


def add_physical_book(db: Session, *, title: str, authors: list[str], publisher: str | None,
                      edition: str | None, category: str | None) -> Book:
    """A book you own on paper: no PDF, just its details (and later a cover)."""
    book = Book(title=title.strip(), publisher=(publisher or "").strip() or None,
                edition=(edition or "").strip() or None, physical_copy=True)
    db.add(book)
    db.flush()
    book.category_id = _category_id(db, category)
    _set_authors(db, book, authors)
    db.commit()
    db.refresh(book)
    return book


def set_cover(db: Session, book: Book, jpeg: bytes) -> None:
    """Replace the cover. Only a real, small JPEG is accepted."""
    if len(jpeg) > 2 * 1024 * 1024:
        raise LibraryError("The cover is larger than 2 MB.")
    if not jpeg.startswith(b"\xff\xd8"):
        raise LibraryError("The cover must be a JPEG picture.")
    row = db.get(BookCover, book.id)
    if row is None:
        db.add(BookCover(book_id=book.id, content=jpeg))
    else:
        row.content = jpeg
        db.add(row)
    book.updated_at = utcnow()
    db.add(book)
    db.commit()


def cover_ids(db: Session, book_ids: list[int]) -> set[int]:
    if not book_ids:
        return set()
    return set(db.exec(select(BookCover.book_id).where(BookCover.book_id.in_(book_ids))).all())


# ---------------------------------------------------------------- helpers

def _set_authors(db: Session, book: Book, names: list[str]) -> None:
    for link in db.exec(select(BookAuthor).where(BookAuthor.book_id == book.id)).all():
        db.delete(link)
    db.flush()
    seen: set[str] = set()
    for pos, name in enumerate(n.strip() for n in names):
        if not name or name.lower() in seen:
            continue
        seen.add(name.lower())
        author = db.exec(select(Author).where(func.lower(Author.name) == name.lower())).first()
        if author is None:
            author = Author(name=name)
            db.add(author)
            db.flush()
        db.add(BookAuthor(book_id=book.id, author_id=author.id, position=pos))


def _category_id(db: Session, name: str | None) -> int | None:
    name = (name or "").strip()
    if not name:
        return None
    cat = db.exec(select(Category).where(func.lower(Category.name) == name.lower())).first()
    if cat is None:
        cat = Category(name=name)
        db.add(cat)
        db.flush()
    return cat.id


def _like(text: str) -> str:
    return "%" + text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%"


# ---------------------------------------------------------------- queries

SORTS = ("title", "added", "updated", "rating")


def list_books(db: Session, *, q: str | None, status: str | None, category: str | None,
               sort: str, desc: bool, page: int, page_size: int,
               physical: bool | None = None) -> tuple[list[Book], int]:
    stmt = select(Book)
    if physical is not None:
        stmt = stmt.where(Book.physical_copy == physical)
    if q and q.strip():
        like = _like(q.strip())
        by_author = (select(BookAuthor.book_id).join(Author, Author.id == BookAuthor.author_id)
                     .where(Author.name.ilike(like, escape="\\")))
        stmt = stmt.where(or_(Book.title.ilike(like, escape="\\"), Book.id.in_(by_author)))
    if status:
        stmt = stmt.where(Book.reading_status == status)
    if category:
        stmt = stmt.join(Category, Category.id == Book.category_id).where(func.lower(Category.name) == category.lower())

    total = db.exec(select(func.count()).select_from(stmt.subquery())).one()

    if sort == "rating":
        order = [Book.rating.is_(None), Book.rating.desc() if desc else Book.rating.asc()]
    else:
        col = {"title": func.lower(Book.title), "added": Book.created_at, "updated": Book.updated_at}[sort]
        order = [col.desc() if desc else col.asc()]
    rows = db.exec(stmt.order_by(*order, Book.id).offset((page - 1) * page_size).limit(page_size)).all()
    return list(rows), total


def authors_for(db: Session, book_ids: list[int]) -> dict[int, list[str]]:
    if not book_ids:
        return {}
    rows = db.exec(
        select(BookAuthor.book_id, Author.name)
        .join(Author, Author.id == BookAuthor.author_id)
        .where(BookAuthor.book_id.in_(book_ids))
        .order_by(BookAuthor.book_id, BookAuthor.position)
    ).all()
    out: dict[int, list[str]] = {i: [] for i in book_ids}
    for book_id, name in rows:
        out[book_id].append(name)
    return out


def files_for(db: Session, book_ids: list[int]) -> dict[int, BookFile]:
    if not book_ids:
        return {}
    return {f.book_id: f for f in db.exec(select(BookFile).where(BookFile.book_id.in_(book_ids))).all()}


def category_names(db: Session, ids: set[int]) -> dict[int, str]:
    if not ids:
        return {}
    return {c.id: c.name for c in db.exec(select(Category).where(Category.id.in_(ids))).all()}


def list_categories(db: Session) -> list[tuple[str, int]]:
    rows = db.exec(
        select(Category.name, func.count(Book.id))
        .join(Book, Book.category_id == Category.id)
        .group_by(Category.id)
        .order_by(func.lower(Category.name))
    ).all()
    return [(n, c) for n, c in rows]


# ---------------------------------------------------------------- update / delete

def update_book(db: Session, book: Book, changes: dict) -> Book:
    if "authors" in changes:
        _set_authors(db, book, changes.pop("authors") or [])
    if "category" in changes:
        book.category_id = _category_id(db, changes.pop("category"))
    new_status = changes.get("reading_status")
    if new_status and new_status != book.reading_status:
        db.add(StatusEvent(event_id=str(uuid.uuid4()), book_id=book.id,
                           old_status=book.reading_status, new_status=new_status))
    for key, value in changes.items():
        setattr(book, key, value)
    book.updated_at = utcnow()
    db.add(book)
    db.commit()
    db.refresh(book)
    return book


def get_cover(db: Session, settings: Settings, book_id: int) -> bytes | None:
    """The cover picture, or None. Covers saved on disk before they moved to the database are read from the
    disk once and copied into the database, so they survive a host that wipes its disk."""
    row = db.get(BookCover, book_id)
    if row is not None:
        return row.content
    f = db.exec(select(BookFile).where(BookFile.book_id == book_id)).first()
    if f is None or not f.cover_name:
        return None
    path = settings.covers_dir / f.cover_name
    if not path.is_file():
        return None
    data = path.read_bytes()
    try:
        db.add(BookCover(book_id=book_id, content=data))
        db.commit()
    except IntegrityError:   # another request copied it first
        db.rollback()
    return data


def delete_book(db: Session, settings: Settings, book: Book) -> None:
    files = db.exec(select(BookFile).where(BookFile.book_id == book.id)).all()
    to_remove = []
    for f in files:
        if f.stored_name:  # device-only books have no file on the server
            to_remove.append(settings.books_dir / f.stored_name)
        if f.cover_name:
            to_remove.append(settings.covers_dir / f.cover_name)   # only exists for covers saved before they moved to the database
        db.delete(f)
    for c in db.exec(select(BookCover).where(BookCover.book_id == book.id)).all():
        db.delete(c)
    for ev in db.exec(select(StatusEvent).where(StatusEvent.book_id == book.id)).all():
        db.delete(ev)
    for rp in db.exec(select(ReadingProgress).where(ReadingProgress.book_id == book.id)).all():
        db.delete(rp)
    for model in (Bookmark, ReadingSession):
        for row in db.exec(select(model).where(model.book_id == book.id)).all():
            db.delete(row)
    for link in db.exec(select(BookAuthor).where(BookAuthor.book_id == book.id)).all():
        db.delete(link)
    notes_service.detach_book(db, book.id)  # notes outlive their book
    db.flush()
    db.delete(book)
    db.commit()
    # Remove files only after the database change succeeded.
    for p in to_remove:
        p.unlink(missing_ok=True)
    # Tidy authors and categories that no longer belong to any book.
    for a in db.exec(select(Author).where(~Author.id.in_(select(BookAuthor.author_id)))).all():
        db.delete(a)
    for c in db.exec(select(Category).where(~Category.id.in_(select(Book.category_id).where(Book.category_id.is_not(None))))).all():
        db.delete(c)
    db.commit()


# ---------------------------------------------------------------- reading progress

class ProgressConflict(LibraryError):
    """Another device saved newer progress; carries the current state."""

    def __init__(self, current: ReadingProgress):
        super().__init__("Your progress was updated on another device.")
        self.current = current


class PageOutOfRange(LibraryError):
    pass


def get_progress(db: Session, book_id: int) -> ReadingProgress | None:
    return db.get(ReadingProgress, book_id)


def save_progress(db: Session, book: Book, page: int, revision: int) -> ReadingProgress:
    """Record the page the owner is on. `revision` is the last revision this device saw (0 if none)."""
    f = db.exec(select(BookFile).where(BookFile.book_id == book.id)).first()
    if f is None:
        raise LibraryError("This book has no PDF to read.")
    if not 1 <= page <= f.page_count:
        raise PageOutOfRange(f"Page must be between 1 and {f.page_count}.")
    row = db.get(ReadingProgress, book.id)
    if row is None:
        row = ReadingProgress(book_id=book.id, page=page, revision=1)
    else:
        if revision != row.revision:
            raise ProgressConflict(row)
        row.page = page
        row.revision += 1
        row.updated_at = utcnow()
    db.add(row)
    # Starting to read moves a book out of "not started". It never marks a book completed.
    if book.reading_status == "not_started":
        db.add(StatusEvent(event_id=str(uuid.uuid4()), book_id=book.id,
                           old_status="not_started", new_status="reading"))
        book.reading_status = "reading"
        book.updated_at = utcnow()
        db.add(book)
    db.commit()
    db.refresh(row)
    return row


# ---------------------------------------------------------------- bookmarks

def _page_count(db: Session, book: Book) -> int:
    f = db.exec(select(BookFile).where(BookFile.book_id == book.id)).first()
    if f is None:
        raise LibraryError("This book has no PDF to read.")
    return f.page_count


def list_bookmarks(db: Session, book_id: int) -> list[Bookmark]:
    return list(db.exec(select(Bookmark).where(Bookmark.book_id == book_id).order_by(Bookmark.page)).all())


def add_bookmark(db: Session, book: Book, page: int, label: str | None) -> tuple[Bookmark, bool]:
    """Returns (bookmark, created). Bookmarking a page twice keeps one bookmark (and updates its label if given)."""
    count = _page_count(db, book)
    if not 1 <= page <= count:
        raise PageOutOfRange(f"Page must be between 1 and {count}.")
    label = (label or "").strip()[:120] or None
    row = db.exec(select(Bookmark).where(Bookmark.book_id == book.id, Bookmark.page == page)).first()
    created = row is None
    if row is None:
        row = Bookmark(book_id=book.id, page=page, label=label)
    elif label is not None:
        row.label = label
    db.add(row)
    try:
        db.commit()
    except IntegrityError:           # a second device added the same page at the same moment
        db.rollback()
        row = db.exec(select(Bookmark).where(Bookmark.book_id == book.id, Bookmark.page == page)).first()
        created = False
    db.refresh(row)
    return row, created


def delete_bookmark(db: Session, book_id: int, bookmark_id: int) -> bool:
    row = db.get(Bookmark, bookmark_id)
    if row is None or row.book_id != book_id:
        return False
    db.delete(row)
    db.commit()
    return True


# ---------------------------------------------------------------- reading sessions

FIRST_REPORT_ALLOWANCE = 30   # seconds a brand-new session may claim in its first report
JITTER_ALLOWANCE = 5          # seconds of slack on top of real elapsed time between reports


def record_session(db: Session, book: Book, event_id: str, active_seconds: int, page: int,
                   pages_visited: int) -> ReadingSession:
    """Create or update one reading session. Active time can never grow faster than the clock:
    between two reports it may increase by at most the real time elapsed (+5 s), so a buggy or
    tampered client cannot invent reading time. Reports are idempotent and never decrease."""
    count = _page_count(db, book)
    if not 1 <= page <= count:
        raise PageOutOfRange(f"Page must be between 1 and {count}.")
    now = utcnow()
    row = db.exec(select(ReadingSession).where(ReadingSession.event_id == event_id)).first()
    if row is None:
        claimed = min(max(active_seconds, 0), FIRST_REPORT_ALLOWANCE)
        row = ReadingSession(event_id=event_id, book_id=book.id, started_at=now, ended_at=now,
                             active_seconds=claimed, start_page=page, end_page=page,
                             pages_visited=1)
    else:
        if row.book_id != book.id:
            raise LibraryError("That session belongs to a different book.")
        elapsed = max((now - row.ended_at).total_seconds(), 0)
        ceiling = row.active_seconds + int(elapsed) + JITTER_ALLOWANCE
        row.active_seconds = max(row.active_seconds, min(active_seconds, ceiling))
        row.ended_at = now
        row.end_page = page
    row.pages_visited = min(max(row.pages_visited, pages_visited), count)
    db.add(row)
    try:
        db.commit()
    except IntegrityError:           # same session created twice at once: let the second report update it
        db.rollback()
        return record_session(db, book, event_id, active_seconds, page, pages_visited)
    db.refresh(row)
    return row


def reading_time(db: Session, book_id: int) -> dict:
    total, sessions, last = db.exec(
        select(func.coalesce(func.sum(ReadingSession.active_seconds), 0),
               func.count(ReadingSession.id), func.max(ReadingSession.ended_at))
        .where(ReadingSession.book_id == book_id, ReadingSession.active_seconds > 0)
    ).one()
    return {"total_seconds": int(total), "sessions": int(sessions), "last_read_at": last}


STREAK_MIN_SECONDS = 60


def _local_date(naive_utc: datetime, tz: ZoneInfo):
    return naive_utc.replace(tzinfo=UTC).astimezone(tz).date()


def dashboard(db: Session, tz: ZoneInfo, now: datetime | None = None) -> dict:
    """Numbers for the Home screen. Everything comes from recorded rows; nothing is estimated.
    `now` is naive UTC (like every stored timestamp) and only exists so tests can fix the clock."""
    now = now or utcnow()
    today = _local_date(now, tz)

    cont = db.exec(
        select(ReadingProgress, Book).join(Book, Book.id == ReadingProgress.book_id)
        .where(Book.reading_status != "completed")
        .order_by(ReadingProgress.updated_at.desc(), Book.id).limit(1)
    ).first()

    rows = db.exec(
        select(ReadingSession.ended_at, ReadingSession.active_seconds)
        .where(ReadingSession.active_seconds > 0, ReadingSession.ended_at >= now - timedelta(days=400))
    ).all()
    per_day: dict = {}
    for ended, secs in rows:
        d = _local_date(ended, tz)
        per_day[d] = per_day.get(d, 0) + secs
    active_days = {d for d, secs in per_day.items() if secs >= STREAK_MIN_SECONDS}
    cursor = today if today in active_days else today - timedelta(days=1)
    streak = 0
    while cursor in active_days:
        streak += 1
        cursor -= timedelta(days=1)

    in_progress = db.exec(select(func.count()).select_from(Book).where(Book.reading_status == "reading")).one()
    total = db.exec(select(func.count()).select_from(Book)).one()
    recent = list(db.exec(select(Book).order_by(Book.created_at.desc(), Book.id.desc()).limit(8)).all())
    return {
        "continue": cont, "today_seconds": int(per_day.get(today, 0)), "streak_days": streak,
        "in_progress": int(in_progress), "total_books": int(total), "recent": recent, "tracking": bool(rows),
    }
