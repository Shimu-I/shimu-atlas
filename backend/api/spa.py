"""Serve the built React app from the backend, so one process (and one port) serves everything.

- Real files in the build folder are served as-is.
- Any other path without a file extension returns index.html, so deep links like /library/3 work on refresh.
- Missing files with an extension (e.g. an old hashed asset) are a real 404, not index.html.
- /api/* is never answered with index.html.
"""
import mimetypes
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse

mimetypes.add_type("application/manifest+json", ".webmanifest")

# Applied to the app's HTML only (not to API or PDF responses, where it could interfere with viewers).
CSP = "; ".join([
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
])

NO_CACHE = {"Cache-Control": "no-cache"}


def _headers(rel: str) -> dict[str, str]:
    if rel.startswith("assets/"):
        return {"Cache-Control": "public, max-age=31536000, immutable"}  # filenames contain a content hash
    if rel in ("sw.js", "manifest.webmanifest", "index.html"):
        return NO_CACHE  # must always be revalidated so updates reach the phone
    return {"Cache-Control": "public, max-age=86400"}


def mount_frontend(app: FastAPI, dist: Path) -> None:
    root = dist.resolve()
    index = root / "index.html"

    @app.api_route("/{full_path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def spa(full_path: str):
        if full_path == "api" or full_path.startswith("api/"):
            raise HTTPException(404, "Not found")
        if full_path:
            candidate = (root / full_path).resolve()
            if candidate.is_file() and candidate.is_relative_to(root):
                return FileResponse(candidate, headers=_headers(full_path))
            if "." in full_path.rsplit("/", 1)[-1]:
                raise HTTPException(404, "Not found")
        return FileResponse(index, headers={**NO_CACHE, "Content-Security-Policy": CSP})
