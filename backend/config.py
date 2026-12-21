from functools import lru_cache
from pathlib import Path

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Configuration from environment variables (prefix ATLAS_) or a .env file."""

    model_config = SettingsConfigDict(env_prefix="ATLAS_", env_file=".env", extra="ignore")

    data_dir: Path = Path("data")
    database_url: str | None = None
    # Single-user, private-network app: no login by default. Set true to require a password.
    auth_required: bool = False
    session_days: int = 30
    cookie_secure: bool = False
    login_max_failures: int = 5
    login_window_seconds: int = 300
    max_upload_mb: int = 300
    frontend_dist: Path = Path("frontend/dist")
    # Needed to create the owner account. Required on a public server, so a stranger who finds the
    # address first cannot claim the library. Leave empty on your own computer.
    setup_token: str | None = None
    # Whether this server may keep PDF files. A public host has no permanent disk: PDFs stay on the devices.
    allow_server_pdfs: bool = True
    # One switch for "this is on the internet". It refuses to start unless sign-in and a setup key are set.
    public: bool = False

    @model_validator(mode="after")
    def _public_means_locked_down(self) -> "Settings":
        if self.public:
            if not self.auth_required:
                raise ValueError("ATLAS_PUBLIC=true needs ATLAS_AUTH_REQUIRED=true, or anyone could open the library.")
            if not self.setup_token or len(self.setup_token) < 16:
                raise ValueError("ATLAS_PUBLIC=true needs ATLAS_SETUP_TOKEN of at least 16 characters, "
                                 "or a stranger could create the owner account first.")
            if not (self.database_url or "").startswith(("postgresql://", "postgres://", "postgresql+psycopg://")):
                raise ValueError("ATLAS_PUBLIC=true needs ATLAS_DATABASE_URL set to a PostgreSQL address. "
                                 "Without it the server would use a SQLite file on a disk that is wiped on every restart.")
            self.cookie_secure = True
            self.allow_server_pdfs = False
        return self

    @property
    def db_url(self) -> str:
        """PostgreSQL via ATLAS_DATABASE_URL. Without it, a local SQLite file (tests and quick trials only)."""
        if self.database_url:
            url = self.database_url
            # Accept the common short forms and always use the modern psycopg 3 driver.
            for old in ("postgresql://", "postgres://"):
                if url.startswith(old):
                    return "postgresql+psycopg://" + url[len(old):]
            return url
        return f"sqlite:///{(self.data_dir / 'database' / 'atlas.db').resolve()}"

    @property
    def books_dir(self) -> Path:
        return self.data_dir / "books"

    @property
    def covers_dir(self) -> Path:
        return self.data_dir / "covers"

    def ensure_dirs(self) -> None:
        for sub in ("database", "books", "covers", "backups"):
            (self.data_dir / sub).mkdir(parents=True, exist_ok=True)


@lru_cache
def get_settings() -> Settings:
    return Settings()
