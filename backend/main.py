from contextlib import asynccontextmanager

from fastapi import FastAPI

from backend import __version__
from backend.api import auth, books, health, notes, sync
from backend.api.spa import mount_frontend
from backend.config import Settings, get_settings
from backend.database.session import make_engine
from backend.services import changelog  # noqa: F401  (registers the change-log hook)
from backend.services.auth import LoginLimiter


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or get_settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        settings.ensure_dirs()
        app.state.engine = make_engine(settings.db_url)
        yield
        app.state.engine.dispose()

    app = FastAPI(title="Shimu Atlas", version=__version__, lifespan=lifespan)
    app.state.settings = settings
    app.state.login_limiter = LoginLimiter(
        settings.login_max_failures, settings.login_window_seconds
    )
    app.include_router(health.router)
    app.include_router(auth.router)
    app.include_router(books.router)
    app.include_router(notes.router)
    app.include_router(sync.router)

    @app.middleware("http")
    async def security_headers(request, call_next):
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("Referrer-Policy", "no-referrer")
        return response

    # Registered last so it can never shadow an API route.
    if (settings.frontend_dist / "index.html").is_file():
        mount_frontend(app, settings.frontend_dist)
    return app


app = create_app()
