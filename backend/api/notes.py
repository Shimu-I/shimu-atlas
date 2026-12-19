from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlmodel import Session

from backend.api.deps import get_db, require_user
from backend.models.library import Book
from backend.models.notes import Note
from backend.services import notes as svc

router = APIRouter(prefix="/api", tags=["notes"], dependencies=[Depends(require_user)])

Body = Annotated[str, StringConstraints(max_length=100_000)]
Title = Annotated[str, StringConstraints(max_length=200)]


class NoteOut(BaseModel):
    id: int
    title: str | None
    body: str
    origin: str
    book_id: int | None
    book_title: str | None
    book_removed: bool   # the note's book was deleted; the title is only a reminder
    page: int | None
    tags: list[str]
    revision: int
    created_at: datetime
    updated_at: datetime
    deleted_at: datetime | None


class NotePage(BaseModel):
    items: list[NoteOut]
    total: int
    page: int
    page_size: int


class NoteCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    title: Title | None = None
    body: Body = ""
    book_id: int | None = None
    page: int | None = Field(default=None, ge=1)
    tags: list[str] = Field(default_factory=list, max_length=svc.MAX_TAGS * 2)


class NotePatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int
    title: Title | None = None
    body: Body | None = None
    book_id: int | None = None
    page: int | None = Field(default=None, ge=1)
    tags: list[str] | None = Field(default=None, max_length=svc.MAX_TAGS * 2)


def _out(db: Session, n: Note) -> NoteOut:
    live = db.get(Book, n.book_id) if n.book_id else None
    return NoteOut(
        id=n.id, title=n.title, body=n.body, origin=n.origin, book_id=n.book_id,
        book_title=live.title if live else n.book_title,
        book_removed=n.book_id is None and n.book_title is not None,
        page=n.page, tags=svc.tags_of(db, n.id), revision=n.revision,
        created_at=n.created_at, updated_at=n.updated_at, deleted_at=n.deleted_at,
    )


def _fail(e: svc.NoteError):
    if isinstance(e, svc.NoteNotFound):
        raise HTTPException(404, str(e)) from None
    raise HTTPException(422, str(e)) from None


@router.get("/notes", response_model=NotePage)
def list_notes(
    q: str = Query(default="", max_length=200), book_id: int | None = None,
    tag: str | None = Query(default=None, max_length=40), trash: bool = False,
    page: int = Query(default=1, ge=1), page_size: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
):
    if trash:
        svc.purge_expired(db)
    rows, total = svc.search(db, q=q, book_id=book_id, tag=tag, in_trash=trash,
                             offset=(page - 1) * page_size, limit=page_size)
    return NotePage(items=[_out(db, n) for n in rows], total=total, page=page, page_size=page_size)


@router.post("/notes", response_model=NoteOut, status_code=201)
def create_note(body: NoteCreate, db: Session = Depends(get_db)):
    try:
        return _out(db, svc.create(db, title=body.title, body=body.body, book_id=body.book_id,
                                   page=body.page, tags=body.tags))
    except svc.NoteError as e:
        _fail(e)


@router.get("/notes/{note_id}", response_model=NoteOut)
def get_note(note_id: int, db: Session = Depends(get_db)):
    try:
        return _out(db, svc.get(db, note_id))
    except svc.NoteError as e:
        _fail(e)


@router.patch("/notes/{note_id}", response_model=NoteOut)
def patch_note(note_id: int, body: NotePatch, db: Session = Depends(get_db)):
    changes = body.model_dump(exclude_unset=True, exclude={"revision"})
    if changes.get("body", "") is None or changes.get("tags", []) is None:
        raise HTTPException(422, "body and tags cannot be null.")
    try:
        return _out(db, svc.update(db, note_id, body.revision, changes))
    except svc.NoteConflict as e:
        return JSONResponse(status_code=409, content={
            "detail": str(e), "current": _out(db, e.current).model_dump(mode="json")})
    except svc.NoteError as e:
        _fail(e)


@router.delete("/notes/{note_id}", status_code=204)
def delete_note(note_id: int, permanent: bool = False, db: Session = Depends(get_db)):
    try:
        svc.purge(db, note_id) if permanent else svc.trash(db, note_id)
    except svc.NoteError as e:
        _fail(e)
    return Response(status_code=204)


@router.post("/notes/{note_id}/restore", response_model=NoteOut)
def restore_note(note_id: int, db: Session = Depends(get_db)):
    try:
        return _out(db, svc.restore(db, note_id))
    except svc.NoteError as e:
        _fail(e)


class TagOut(BaseModel):
    name: str
    count: int


@router.get("/tags", response_model=list[TagOut])
def list_tags(db: Session = Depends(get_db)):
    return [TagOut(name=n, count=c) for n, c in svc.tag_counts(db)]
