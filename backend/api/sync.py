from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlmodel import Session

from backend.api.deps import get_db, require_user
from backend.services import sync as svc

router = APIRouter(prefix="/api/sync", tags=["sync"], dependencies=[Depends(require_user)])

UUID_RE = r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"


class ChangeIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    change_id: str = Field(pattern=UUID_RE)          # made by the device; makes a retry safe
    entity: Literal["note", "bookmark", "book"]
    uid: str = Field(pattern=UUID_RE)
    op: Literal["upsert", "delete"]
    base_revision: int = Field(default=0, ge=0)      # notes: the revision this device last saw
    base: dict | None = None                          # books: the values this device started from
    data: dict | None = None


class PushIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    changes: list[ChangeIn] = Field(max_length=200)


@router.get("/pull")
def pull(after: int = Query(default=0, ge=0), limit: int = Query(default=svc.PULL_LIMIT, ge=1, le=svc.PULL_LIMIT),
         db: Session = Depends(get_db)) -> dict:
    """Everything that changed after cursor `after`. Keep the returned `cursor` and ask again from it."""
    return svc.pull(db, after, limit)


@router.post("/push")
def push(body: PushIn, db: Session = Depends(get_db)) -> dict:
    return {"results": svc.push(db, [c.model_dump() for c in body.changes])}
