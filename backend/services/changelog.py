"""Records every change to synced items in `change_log`, whichever code path made it.

A hook runs just before each database flush, looks at the books, notes and bookmarks that were
added, edited or removed, and adds the log rows in the same transaction. If the change is rolled
back, so is its log row. Nothing else in the app needs to remember to write to the log."""
from sqlalchemy import event
from sqlmodel import Session

from backend.models.library import Book, Bookmark
from backend.models.notes import Note
from backend.models.sync import ChangeLog

TRACKED = {Book: "book", Note: "note", Bookmark: "bookmark"}


def _entity(obj) -> str | None:
    return TRACKED.get(type(obj))


@event.listens_for(Session, "before_flush")
def _record_changes(session: Session, flush_context, instances) -> None:
    seen: dict[tuple[str, str], str] = {}
    for obj in session.new:
        if (e := _entity(obj)):
            seen[(e, obj.uid)] = "upsert"
    for obj in session.dirty:
        if (e := _entity(obj)) and session.is_modified(obj, include_collections=False):
            seen.setdefault((e, obj.uid), "upsert")
    for obj in session.deleted:
        if (e := _entity(obj)):
            seen[(e, obj.uid)] = "delete"   # a delete beats an edit made in the same step
    for (entity, uid), op in seen.items():
        session.add(ChangeLog(entity=entity, uid=uid, op=op))
