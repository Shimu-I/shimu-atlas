import hashlib
import uuid
from datetime import datetime
from typing import Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile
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
    sha256: str
    on_server: bool  # false when the PDF lives only on the owner's devices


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
    covers = svc.cover_ids(db, ids)
    out = []
    for b in books:
        f = files.get(b.id)
        out.append(BookOut(
            id=b.id, title=b.title, authors=authors.get(b.id, []), publisher=b.publisher, edition=b.edition,
            publication_year=b.publication_year, isbn=b.isbn, description=b.description,
            category=cats.get(b.category_id), difficulty=b.difficulty, physical_copy=b.physical_copy,
            rating=b.rating, review=b.review, reading_status=b.reading_status,
            pdf=PdfOut(page_count=f.page_count, size_bytes=f.size_bytes, original_filename=f.original_filename,
                       sha256=f.sha256, on_server=bool(f.stored_name)) if f else None,
            has_cover=bool(f and f.cover_name) or b.id in covers, created_at=b.created_at, updated_at=b.updated_at,
        ))
    return out


def _get_or_404(db: Session, book_id: int) -> Book:
    book = db.get(Book, book_id)
    if book is None:
        raise HTTPException(404, "Book not found")
    return book


@router.post("/books/upload", response_model=BookOut, status_code=201)
def upload_book(request: Request, file: UploadFile = File(...), db: Session = Depends(get_db)):
    if not request.app.state.settings.allow_server_pdfs:
        raise HTTPException(403, "This server does not keep PDFs. Add the book from the app; the file stays on your device.")
    try:
        book = svc.save_upload(db, request.app.state.settings, file)
    except svc.DuplicateBook as e:
        return JSONResponse(status_code=409, content={"detail": str(e), "book_id": e.book_id})
    except svc.FileTooLarge as e:
        raise HTTPException(413, str(e)) from e
    except svc.LibraryError as e:
        raise HTTPException(422, str(e)) from e
    return _serialize(db, [book])[0]


@router.post("/books/register", response_model=BookOut, status_code=201)
async def register_book(
    request: Request,
    sha256: str = Form(...),
    filename: str = Form(..., max_length=255),
    size_bytes: int = Form(..., ge=1),
    page_count: int = Form(..., ge=1, le=100_000),
    title: str | None = Form(default=None, max_length=500),
    author: str | None = Form(default=None, max_length=500),
    cover: UploadFile | None = File(default=None),
    db: Session = Depends(get_db),
):
    """Add a book whose PDF stays on the device. The browser sends the fingerprint, details and a small cover."""
    cover_bytes = await cover.read(2 * 1024 * 1024 + 1) if cover else None
    try:
        book = svc.register_device_book(
            db, request.app.state.settings, sha256=sha256.lower(), filename=filename, size_bytes=size_bytes,
            page_count=page_count, meta_title=title, meta_author=author, cover_jpeg=cover_bytes)
    except svc.DuplicateBook as e:
        return JSONResponse(status_code=409, content={"detail": str(e), "book_id": e.book_id})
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
    physical: bool | None = Query(default=None, description="true: only books you own on paper"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=24, ge=1, le=100),
    db: Session = Depends(get_db),
) -> BookPage:
    rows, total = svc.list_books(db, q=q, status=status, category=category, sort=sort,
                                 desc=order == "desc", page=page, page_size=page_size, physical=physical)
    return BookPage(items=_serialize(db, rows), total=total, page=page, page_size=page_size)


class PhysicalIn(BaseModel):
    title: str = Field(min_length=1, max_length=300)
    authors: list[str] = Field(default_factory=list, max_length=10)
    publisher: str | None = Field(default=None, max_length=200)
    edition: str | None = Field(default=None, max_length=100)
    category: str | None = Field(default=None, max_length=100)


@router.post("/books/physical", response_model=BookOut, status_code=201)
def add_physical(body: PhysicalIn, db: Session = Depends(get_db)) -> BookOut:
    if not body.title.strip():
        raise HTTPException(422, "Title cannot be empty")
    return _serialize(db, [svc.add_physical_book(
        db, title=body.title, authors=body.authors, publisher=body.publisher,
        edition=body.edition, category=body.category)])[0]


@router.put("/books/{book_id}/cover", response_model=BookOut)
async def put_cover(book_id: int, cover: UploadFile = File(...), db: Session = Depends(get_db)) -> BookOut:
    book = _get_or_404(db, book_id)
    data = await cover.read(2 * 1024 * 1024 + 1)
    try:
        svc.set_cover(db, book, data)
    except svc.LibraryError as e:
        raise HTTPException(422, str(e)) from e
    return _serialize(db, [book])[0]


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
    data = svc.get_cover(db, request.app.state.settings, book_id)
    if data is None:
        raise HTTPException(404, "No cover")
    etag = '"' + hashlib.sha256(data).hexdigest()[:24] + '"'
    headers = {"Cache-Control": "private, max-age=86400", "ETag": etag, "X-Content-Type-Options": "nosniff"}
    if request.headers.get("if-none-match") == etag:   # the browser already has this exact picture
        return Response(status_code=304, headers=headers)
    return Response(data, media_type="image/jpeg", headers=headers)


@router.get("/books/{book_id}/file")
def get_file(book_id: int, request: Request, db: Session = Depends(get_db)):
    """The PDF itself. Only reachable when signed in; FileResponse honours HTTP Range requests."""
    _get_or_404(db, book_id)
    f = svc.files_for(db, [book_id]).get(book_id)
    path = request.app.state.settings.books_dir / f.stored_name if f and f.stored_name else None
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


# ---------------------------------------------------------------- bookmarks and reading time

class BookmarkOut(BaseModel):
    id: int
    page: int
    label: str | None
    created_at: datetime


class BookmarkIn(BaseModel):
    page: int = Field(ge=1)
    label: str | None = Field(default=None, max_length=120)


@router.get("/books/{book_id}/bookmarks", response_model=list[BookmarkOut])
def list_bookmarks(book_id: int, db: Session = Depends(get_db)):
    _get_or_404(db, book_id)
    return svc.list_bookmarks(db, book_id)


@router.post("/books/{book_id}/bookmarks", response_model=BookmarkOut)
def add_bookmark(book_id: int, body: BookmarkIn, response: Response, db: Session = Depends(get_db)):
    book = _get_or_404(db, book_id)
    try:
        row, created = svc.add_bookmark(db, book, body.page, body.label)
    except svc.LibraryError as e:
        raise HTTPException(422, str(e)) from e
    response.status_code = 201 if created else 200
    return row


@router.delete("/books/{book_id}/bookmarks/{bookmark_id}", status_code=204)
def delete_bookmark(book_id: int, bookmark_id: int, db: Session = Depends(get_db)):
    _get_or_404(db, book_id)
    if not svc.delete_bookmark(db, book_id, bookmark_id):
        raise HTTPException(404, "Bookmark not found")


class SessionIn(BaseModel):
    active_seconds: int = Field(ge=0, le=86_400)
    page: int = Field(ge=1)
    pages_visited: int = Field(default=1, ge=1)


class SessionOut(BaseModel):
    active_seconds: int
    pages_visited: int


@router.put("/books/{book_id}/reading-sessions/{event_id}", response_model=SessionOut)
def put_reading_session(book_id: int, event_id: str, body: SessionIn, db: Session = Depends(get_db)):
    book = _get_or_404(db, book_id)
    try:
        event_id = str(uuid.UUID(event_id))
    except ValueError:
        raise HTTPException(422, "Session id must be a UUID.") from None
    try:
        row = svc.record_session(db, book, event_id, body.active_seconds, body.page, body.pages_visited)
    except svc.LibraryError as e:
        raise HTTPException(422, str(e)) from e
    return SessionOut(active_seconds=row.active_seconds, pages_visited=row.pages_visited)


@router.get("/books/{book_id}/reading-time")
def get_reading_time(book_id: int, db: Session = Depends(get_db)) -> dict:
    _get_or_404(db, book_id)
    return svc.reading_time(db, book_id)


class ContinueOut(BaseModel):
    book: BookOut
    page: int
    page_count: int


class DashboardOut(BaseModel):
    continue_reading: ContinueOut | None
    today_seconds: int
    streak_days: int
    in_progress: int
    total_books: int
    tracking: bool
    recent: list[BookOut]


@router.get("/dashboard", response_model=DashboardOut)
def get_dashboard(tz: str = Query(default="UTC", max_length=64), db: Session = Depends(get_db)):
    try:
        zone = ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError, OSError):
        raise HTTPException(422, "Unknown time zone.") from None
    d = svc.dashboard(db, zone)
    cont = None
    if d["continue"]:
        prog, book = d["continue"]
        out = _serialize(db, [book])[0]
        cont = ContinueOut(book=out, page=prog.page, page_count=out.pdf.page_count if out.pdf else prog.page)
    return DashboardOut(
        continue_reading=cont, today_seconds=d["today_seconds"], streak_days=d["streak_days"],
        in_progress=d["in_progress"], total_books=d["total_books"], tracking=d["tracking"],
        recent=_serialize(db, d["recent"]),
    )
