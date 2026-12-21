import uuid

from pydantic import NaiveDatetime
from sqlalchemy import Column, LargeBinary, UniqueConstraint
from sqlmodel import Field, SQLModel

from backend.models.auth import utcnow

READING_STATUSES = ("not_started", "reading", "paused", "completed", "revisit")
DIFFICULTIES = ("beginner", "intermediate", "advanced")


class Author(SQLModel, table=True):
    __tablename__ = "authors"

    id: int | None = Field(default=None, primary_key=True)
    name: str = Field(index=True, unique=True, max_length=200)


class Category(SQLModel, table=True):
    __tablename__ = "categories"

    id: int | None = Field(default=None, primary_key=True)
    name: str = Field(index=True, unique=True, max_length=100)


def new_uid() -> str:
    """Identity made on any device, so items created offline never clash. The number id stays for links."""
    return str(uuid.uuid4())


class Book(SQLModel, table=True):
    __tablename__ = "books"

    id: int | None = Field(default=None, primary_key=True)
    uid: str = Field(default_factory=new_uid, unique=True, index=True, max_length=36)
    title: str = Field(index=True, max_length=300)
    publisher: str | None = Field(default=None, max_length=200)
    edition: str | None = Field(default=None, max_length=100)
    publication_year: int | None = None
    isbn: str | None = Field(default=None, max_length=20)
    description: str | None = None
    category_id: int | None = Field(default=None, foreign_key="categories.id", index=True)
    difficulty: str | None = Field(default=None, max_length=20)
    physical_copy: bool = False
    rating: int | None = None
    review: str | None = None
    # Only the user ever sets "completed"; opening the last page never does.
    reading_status: str = Field(default="not_started", max_length=20, index=True)
    created_at: NaiveDatetime = Field(default_factory=utcnow)
    updated_at: NaiveDatetime = Field(default_factory=utcnow)


class BookAuthor(SQLModel, table=True):
    __tablename__ = "book_authors"

    book_id: int = Field(foreign_key="books.id", primary_key=True)
    author_id: int = Field(foreign_key="authors.id", primary_key=True, index=True)
    position: int = 0


class BookFile(SQLModel, table=True):
    """One stored PDF. The SHA-256 is unique, so the same file can never be stored twice."""

    __tablename__ = "book_files"

    id: int | None = Field(default=None, primary_key=True)
    book_id: int = Field(foreign_key="books.id", index=True)
    sha256: str = Field(unique=True, index=True, max_length=64)
    original_filename: str = Field(max_length=255)
    size_bytes: int
    page_count: int
    stored_name: str = Field(max_length=80)  # "<sha256>.pdf"; never derived from user input
    cover_name: str | None = Field(default=None, max_length=80)
    created_at: NaiveDatetime = Field(default_factory=utcnow)


class BookCover(SQLModel, table=True):
    """The small cover picture (JPEG), kept in the database so it survives a host with no permanent disk."""

    __tablename__ = "book_covers"

    book_id: int = Field(foreign_key="books.id", primary_key=True)
    content: bytes = Field(sa_column=Column(LargeBinary, nullable=False))


class StatusEvent(SQLModel, table=True):
    """History of reading-status changes (feeds the Analytics module later)."""

    __tablename__ = "status_events"

    id: int | None = Field(default=None, primary_key=True)
    event_id: str = Field(unique=True, index=True, max_length=36)
    book_id: int = Field(foreign_key="books.id", index=True)
    old_status: str | None = Field(default=None, max_length=20)
    new_status: str = Field(max_length=20)
    occurred_at: NaiveDatetime = Field(default_factory=utcnow)


class ReadingProgress(SQLModel, table=True):
    """Where the owner is in a book. One row per book; `revision` makes syncing between devices safe:
    a device that saved from an old revision is refused instead of overwriting newer progress."""

    __tablename__ = "reading_progress"

    book_id: int = Field(foreign_key="books.id", primary_key=True)
    page: int = Field(ge=1)
    revision: int = 1
    updated_at: NaiveDatetime = Field(default_factory=utcnow)


class Bookmark(SQLModel, table=True):
    """A page the owner marked. One per (book, page)."""

    __tablename__ = "bookmarks"
    __table_args__ = (UniqueConstraint("book_id", "page", name="uq_bookmarks_book_page"),)

    id: int | None = Field(default=None, primary_key=True)
    uid: str = Field(default_factory=new_uid, unique=True, index=True, max_length=36)
    book_id: int = Field(foreign_key="books.id", index=True)
    page: int = Field(ge=1)
    label: str | None = Field(default=None, max_length=120)
    created_at: NaiveDatetime = Field(default_factory=utcnow)


class ReadingSession(SQLModel, table=True):
    """One stretch of active reading. `event_id` is made by the browser so retries never double-count.
    Only active time is stored (tab visible and recent activity); see docs/ANALYTICS_PLAN.md."""

    __tablename__ = "reading_sessions"

    id: int | None = Field(default=None, primary_key=True)
    event_id: str = Field(unique=True, index=True, max_length=36)
    book_id: int = Field(foreign_key="books.id", index=True)
    started_at: NaiveDatetime = Field(default_factory=utcnow)
    ended_at: NaiveDatetime = Field(default_factory=utcnow)
    active_seconds: int = 0
    start_page: int = 1
    end_page: int = 1
    pages_visited: int = 1
