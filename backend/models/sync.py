from pydantic import NaiveDatetime
from sqlmodel import Field, SQLModel

from backend.models.auth import utcnow


class ChangeLog(SQLModel, table=True):
    """One row for every create, edit or delete of a synced item. Devices ask for "everything after
    number N" to catch up. `seq` only ever grows, so it is a safe bookmark for each device."""

    __tablename__ = "change_log"

    seq: int | None = Field(default=None, primary_key=True)
    entity: str = Field(max_length=20, index=True)   # "book", "note" or "bookmark"
    uid: str = Field(max_length=36, index=True)
    op: str = Field(max_length=10)                     # "upsert" or "delete"
    at: NaiveDatetime = Field(default_factory=utcnow)


class AppliedChange(SQLModel, table=True):
    """Remembers each change a device pushed and what the answer was. A device that retries after a
    dropped connection gets the same answer back and nothing is applied twice."""

    __tablename__ = "applied_changes"

    change_id: str = Field(primary_key=True, max_length=36)
    result: str   # the JSON answer that was given
    at: NaiveDatetime = Field(default_factory=utcnow)
