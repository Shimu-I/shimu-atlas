from functools import lru_cache
from pathlib import Path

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
