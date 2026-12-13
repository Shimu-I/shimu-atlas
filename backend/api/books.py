from datetime import datetime
from typing import Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse
from pydantic import BaseModel, Field, field_validator
from sqlmodel import Session

from backend.api.deps import get_db, require_user
from backend.models.library import Book
from backend.services import books as svc

router = APIRouter(prefix="/api", tags=["library"], dependencies=[Depends(require_user)])

Status = Literal["not_started", "reading", "paused", "completed", "revisit"]
Difficulty = Literal["beginner", "intermediate", "advanced"]


class PdfOut(BaseModel):
    page_count: int
    size_bytes: int
    original_filename: str


class BookOut(BaseModel):
    id: int
    title: str
    authors: list[str]
    publisher: str | None
    edition: str | None
    publication_year: int | None
    isbn: str | None
    description: str | None
    category: str | None
    difficulty: str | None
    physical_copy: bool
    rating: int | None
    review: str | None
    reading_status: str
    pdf: PdfOut | None
    has_cover: bool
    created_at: datetime
    updated_at: datetime


class BookPage(BaseModel):
    items: list[BookOut]
    total: int
    page: int
    page_size: int


class BookUpdate(BaseModel):
    """Only fields that are sent are changed. Empty text clears an optional field."""

    title: str | None = Field(default=None, min_length=1, max_length=300)
    authors: list[str] | None = Field(default=None, max_length=10)
    publisher: str | None = Field(default=None, max_length=200)
    edition: str | None = Field(default=None, max_length=100)
    publication_year: int | None = Field(default=None, ge=1000, le=2100)
    isbn: str | None = Field(default=None, max_length=20)
    description: str | None = Field(default=None, max_length=20000)
    category: str | None = Field(default=None, max_length=100)
    difficulty: Difficulty | None = None
    physical_copy: bool | None = None
    rating: int | None = Field(default=None, ge=1, le=5)
    review: str | None = Field(default=None, max_length=20000)
    reading_status: Status | None = None

    @field_validator("isbn")
    @classmethod
    def _isbn(cls, v: str | None) -> str | None:
        if v is None or not v.strip():
            return None
        cleaned = v.strip()
        digits = cleaned.replace("-", "").replace(" ", "")
        if not (len(digits) in (10, 13) and digits[:-1].isdigit() and (digits[-1].isdigit() or digits[-1] in "Xx")):
            raise ValueError("ISBN must have 10 or 13 digits")
        return cleaned


def _serialize(db: Session, books: list[Book]) -> list[BookOut]:
    ids = [b.id for b in books]
    authors = svc.authors_for(db, ids)
    files = svc.files_for(db, ids)
    cats = svc.category_names(db, {b.category_id for b in books if b.category_id})
    out = []
    for b in books:
        f = files.get(b.id)
        out.append(BookOut(
            id=b.id, title=b.title, authors=authors.get(b.id, []), publisher=b.publisher, edition=b.edition,
            publication_year=b.publication_year, isbn=b.isbn, description=b.description,
            category=cats.get(b.category_id), difficulty=b.difficulty, physical_copy=b.physical_copy,
            rating=b.rating, review=b.review, reading_status=b.reading_status,
            pdf=PdfOut(page_count=f.page_count, size_bytes=f.size_bytes, original_filename=f.original_filename) if f else None,
            has_cover=bool(f and f.cover_name), created_at=b.created_at, updated_at=b.updated_at,
        ))
    return out


def _get_or_404(db: Session, book_id: int) -> Book:
    book = db.get(Book, book_id)
    if book is None:
        raise HTTPException(404, "Book not found")
    return book


@router.post("/books/upload", response_model=BookOut, status_code=201)
def upload_book(request: Request, file: UploadFile = File(...), db: Session = Depends(get_db)):
    try:
        book = svc.save_upload(db, request.app.state.settings, file)
    except svc.DuplicateBook as e:
        return JSONResponse(status_code=409, content={"detail": str(e), "book_id": e.book_id})
    except svc.FileTooLarge as e:
        raise HTTPException(413, str(e)) from e
    except svc.LibraryError as e:
        raise HTTPException(422, str(e)) from e
    return _serialize(db, [book])[0]


@router.get("/books", response_model=BookPage)
def list_books(
    q: str | None = Query(default=None, max_length=200),
    status: Status | None = None,
    category: str | None = Query(default=None, max_length=100),
    sort: Literal["title", "added", "updated", "rating"] = "title",
    order: Literal["asc", "desc"] = "asc",
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=24, ge=1, le=100),
    db: Session = Depends(get_db),
) -> BookPage:
    rows, total = svc.list_books(db, q=q, status=status, category=category, sort=sort,
                                 desc=order == "desc", page=page, page_size=page_size)
    return BookPage(items=_serialize(db, rows), total=total, page=page, page_size=page_size)


@router.get("/books/{book_id}", response_model=BookOut)
def get_book(book_id: int, db: Session = Depends(get_db)) -> BookOut:
    return _serialize(db, [_get_or_404(db, book_id)])[0]


@router.patch("/books/{book_id}", response_model=BookOut)
def update_book(book_id: int, body: BookUpdate, db: Session = Depends(get_db)) -> BookOut:
    book = _get_or_404(db, book_id)
    changes = body.model_dump(exclude_unset=True)
    if "title" in changes and changes["title"] is None:
        raise HTTPException(422, "Title cannot be empty")
    for key in ("publisher", "edition", "description", "review"):
        if key in changes and isinstance(changes[key], str) and not changes[key].strip():
            changes[key] = None
    if "reading_status" in changes and changes["reading_status"] is None:
        raise HTTPException(422, "Reading status cannot be empty")
    if "physical_copy" in changes and changes["physical_copy"] is None:
        raise HTTPException(422, "physical_copy must be true or false")
    return _serialize(db, [svc.update_book(db, book, changes)])[0]


@router.delete("/books/{book_id}", status_code=204)
def delete_book(book_id: int, request: Request, db: Session = Depends(get_db)) -> None:
    svc.delete_book(db, request.app.state.settings, _get_or_404(db, book_id))


@router.get("/books/{book_id}/cover")
def get_cover(book_id: int, request: Request, db: Session = Depends(get_db)):
    _get_or_404(db, book_id)
    f = svc.files_for(db, [book_id]).get(book_id)
    if not f or not f.cover_name:
        raise HTTPException(404, "No cover")
    path = request.app.state.settings.covers_dir / f.cover_name
    if not path.is_file():
        raise HTTPException(404, "No cover")
    return FileResponse(path, media_type="image/jpeg",
                        headers={"Cache-Control": "private, max-age=86400", "X-Content-Type-Options": "nosniff"})


@router.get("/books/{book_id}/file")
def get_file(book_id: int, request: Request, db: Session = Depends(get_db)):
    """The PDF itself. Only reachable when signed in; FileResponse honours HTTP Range requests."""
    _get_or_404(db, book_id)
    f = svc.files_for(db, [book_id]).get(book_id)
    path = request.app.state.settings.books_dir / f.stored_name if f else None
    if not path or not path.is_file():
        raise HTTPException(404, "No PDF stored for this book")
    return FileResponse(path, media_type="application/pdf",
                        headers={"Content-Disposition": "inline", "X-Content-Type-Options": "nosniff",
                                 "Cache-Control": "private, no-store"})


@router.get("/categories")
def categories(db: Session = Depends(get_db)) -> list[dict]:
    return [{"name": n, "count": c} for n, c in svc.list_categories(db)]


class ProgressOut(BaseModel):
    page: int
    revision: int
    page_count: int
    updated_at: datetime


class ProgressIn(BaseModel):
    page: int = Field(ge=1)
    revision: int = Field(ge=0, description="Last revision this device saw; 0 if it has none")


def _progress_out(db: Session, book_id: int, row) -> ProgressOut:
    f = svc.files_for(db, [book_id]).get(book_id)
    return ProgressOut(page=row.page, revision=row.revision,
                       page_count=f.page_count if f else row.page, updated_at=row.updated_at)


@router.get("/books/{book_id}/progress", response_model=ProgressOut | None)
def get_progress(book_id: int, db: Session = Depends(get_db)):
    _get_or_404(db, book_id)
    row = svc.get_progress(db, book_id)
    return _progress_out(db, book_id, row) if row else None


@router.put("/books/{book_id}/progress", response_model=ProgressOut)
def put_progress(book_id: int, body: ProgressIn, db: Session = Depends(get_db)):
    book = _get_or_404(db, book_id)
    try:
        row = svc.save_progress(db, book, body.page, body.revision)
    except svc.ProgressConflict as e:
        out = _progress_out(db, book_id, e.current)
        return JSONResponse(status_code=409, content={"detail": str(e), "current": out.model_dump(mode="json")})
    except svc.LibraryError as e:
        raise HTTPException(422, str(e)) from e
    return _progress_out(db, book_id, row)
