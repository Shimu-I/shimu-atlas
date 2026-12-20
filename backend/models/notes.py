from pydantic import NaiveDatetime
from sqlmodel import Field, SQLModel

from backend.models.auth import utcnow
from backend.models.library import new_uid


class Note(SQLModel, table=True):
    """A note written by the owner (origin "user"). It may be about a book and page, or stand alone.
    `revision` makes saving from two devices safe. `book_title` remembers the title so that a note
    keeps its context after its book is deleted. `deleted_at` puts it in the trash instead of erasing it."""

    __tablename__ = "notes"

    id: int | None = Field(default=None, primary_key=True)
    uid: str = Field(default_factory=new_uid, unique=True, index=True, max_length=36)
    title: str | None = Field(default=None, max_length=200)
    body: str = ""
    origin: str = Field(default="user", max_length=20)
    book_id: int | None = Field(default=None, foreign_key="books.id", index=True)
    book_title: str | None = Field(default=None, max_length=300)
    page: int | None = Field(default=None, ge=1)
    revision: int = 1
    created_at: NaiveDatetime = Field(default_factory=utcnow)
    updated_at: NaiveDatetime = Field(default_factory=utcnow)
    deleted_at: NaiveDatetime | None = Field(default=None, index=True)


class Tag(SQLModel, table=True):
    """Tags are stored lower-case, so "ML" and "ml" are the same tag."""

    __tablename__ = "tags"

    id: int | None = Field(default=None, primary_key=True)
    name: str = Field(index=True, unique=True, max_length=40)


class NoteTag(SQLModel, table=True):
    __tablename__ = "note_tags"

    note_id: int = Field(foreign_key="notes.id", primary_key=True)
    tag_id: int = Field(foreign_key="tags.id", primary_key=True)


class NoteEvent(SQLModel, table=True):
    """Feeds Analytics (docs/ANALYTICS_PLAN.md). No foreign key: the history outlives a purged note."""

    __tablename__ = "note_events"

    id: int | None = Field(default=None, primary_key=True)
    note_id: int = Field(index=True)
    kind: str = Field(max_length=20)  # created | edited | deleted | restored
    at: NaiveDatetime = Field(default_factory=utcnow)
