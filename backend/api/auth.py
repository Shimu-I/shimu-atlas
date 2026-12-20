import hmac

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from sqlmodel import Session

from backend.api.deps import COOKIE_NAME, get_db, require_user
from backend.models.auth import User
from backend.services import auth as auth_service

router = APIRouter(prefix="/api/auth", tags=["auth"])


class Credentials(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=10, max_length=256)


class SetupIn(Credentials):
    setup_key: str | None = Field(default=None, max_length=256)


class UserOut(BaseModel):
    id: int
    username: str


class MeOut(UserOut):
    auth_required: bool


def _set_cookie(request: Request, response: Response, token: str) -> None:
    settings = request.app.state.settings
    response.set_cookie(
        COOKIE_NAME,
        token,
        max_age=settings.session_days * 86400,
        httponly=True,
        secure=settings.cookie_secure,
        samesite="lax",
        path="/",
    )


@router.get("/status")
def status(request: Request, db: Session = Depends(get_db)) -> dict:
    """Lets the UI decide between first-run setup and login."""
    required = request.app.state.settings.auth_required
    return {
        "auth_required": required,
        "setup_required": required and auth_service.user_count(db) == 0,
        "setup_key_required": bool(request.app.state.settings.setup_token),
    }


@router.post("/setup", response_model=UserOut, status_code=201)
def setup(
    creds: SetupIn, request: Request, response: Response, db: Session = Depends(get_db)
) -> UserOut:
    """Create the single owner account. Only allowed while no user exists, and, when the server has a
    setup key, only with that key."""
    if auth_service.user_count(db) > 0:
        raise HTTPException(status_code=409, detail="Account already exists")
    expected = request.app.state.settings.setup_token
    if expected:
        limiter = request.app.state.login_limiter
        key = "setup:" + (request.client.host if request.client else "unknown")
        if limiter.blocked(key):
            raise HTTPException(status_code=429, detail="Too many failed attempts. Try again later.")
        if not hmac.compare_digest((creds.setup_key or "").encode(), expected.encode()):
            limiter.record_failure(key)
            raise HTTPException(status_code=403, detail="The setup key is not right.")
        limiter.reset(key)
    user = auth_service.create_user(db, creds.username, creds.password)
    token = auth_service.create_session(db, user, request.app.state.settings.session_days)
    _set_cookie(request, response, token)
    return UserOut(id=user.id, username=user.username)


@router.post("/login", response_model=UserOut)
def login(
    creds: Credentials, request: Request, response: Response, db: Session = Depends(get_db)
) -> UserOut:
    limiter = request.app.state.login_limiter
    key = request.client.host if request.client else "unknown"
    if limiter.blocked(key):
        raise HTTPException(status_code=429, detail="Too many failed attempts. Try again later.")
    user = auth_service.authenticate(db, creds.username, creds.password)
    if user is None:
        limiter.record_failure(key)
        raise HTTPException(status_code=401, detail="Invalid username or password")
    limiter.reset(key)
    token = auth_service.create_session(db, user, request.app.state.settings.session_days)
    _set_cookie(request, response, token)
    return UserOut(id=user.id, username=user.username)


@router.post("/logout", status_code=204)
def logout(
    response: Response,
    db: Session = Depends(get_db),
    token: str | None = Cookie(default=None, alias=COOKIE_NAME),
) -> None:
    auth_service.delete_session(db, token)
    response.delete_cookie(COOKIE_NAME, path="/")


@router.get("/me", response_model=MeOut)
def me(request: Request, user: User = Depends(require_user)) -> MeOut:
    return MeOut(
        id=user.id,
        username=user.username,
        auth_required=request.app.state.settings.auth_required,
    )
