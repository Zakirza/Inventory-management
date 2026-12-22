"""Application configuration and Asia/Kolkata date/time helpers."""

from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import date, datetime
from pathlib import Path
from zoneinfo import ZoneInfo

from dotenv import load_dotenv

IST = ZoneInfo("Asia/Kolkata")

# Load .env from project root first, then backend/.env if present (never override explicit env vars).
_BACKEND_DIR = Path(__file__).resolve().parent.parent
_ROOT_DIR = _BACKEND_DIR.parent
load_dotenv(_ROOT_DIR / ".env")
load_dotenv(_BACKEND_DIR / ".env")


@dataclass(frozen=True)
class Settings:
    google_key_file: str
    sheet_id: str
    storage_backend: str = "excel"
    excel_file: str = "./data/inventory.xlsx"
    default_user_email: str = "dealer@local"
    cache_ttl_seconds: float = 15.0
    cors_origins: tuple[str, ...] = (
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    )
    auth_enabled: bool = True
    auth_secret: str = ""
    auth_file: str = "./data/users_auth.json"
    session_ttl_hours: int = 12

    @classmethod
    def from_env(cls) -> Settings:
        raw_origins = os.getenv(
            "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
        )
        origins = tuple(o.strip() for o in raw_origins.split(",") if o.strip())
        ttl_raw = os.getenv("SHEET_CACHE_TTL_SECONDS", "15")
        try:
            ttl = max(0.0, float(ttl_raw))
        except ValueError as exc:
            raise ValueError(
                f"Invalid SHEET_CACHE_TTL_SECONDS value: {ttl_raw!r}"
            ) from exc

        backend_raw = os.getenv("STORAGE_BACKEND", "excel").strip().lower()
        if backend_raw not in ("excel", "sheets"):
            raise ValueError(
                f"Invalid STORAGE_BACKEND {backend_raw!r}; expected 'excel' or 'sheets'"
            )

        auth_enabled_raw = os.getenv("AUTH_ENABLED", "true").strip().lower()
        auth_enabled = auth_enabled_raw not in ("false", "0", "no", "off")
        session_ttl_raw = os.getenv("SESSION_TTL_HOURS", "12").strip()
        try:
            session_ttl_hours = max(1, int(session_ttl_raw))
        except ValueError as exc:
            raise ValueError(
                f"Invalid SESSION_TTL_HOURS value: {session_ttl_raw!r}"
            ) from exc

        return cls(
            google_key_file=os.getenv("GOOGLE_KEY_FILE", "").strip(),
            sheet_id=os.getenv("SHEET_ID", "").strip(),
            storage_backend=backend_raw,
            excel_file=os.getenv("EXCEL_FILE", "./data/inventory.xlsx").strip()
            or "./data/inventory.xlsx",
            default_user_email=os.getenv("DEFAULT_USER_EMAIL", "dealer@local").strip()
            or "dealer@local",
            cache_ttl_seconds=ttl,
            cors_origins=origins,
            auth_enabled=auth_enabled,
            auth_secret=os.getenv("AUTH_SECRET", "").strip(),
            auth_file=os.getenv("AUTH_FILE", "./data/users_auth.json").strip()
            or "./data/users_auth.json",
            session_ttl_hours=session_ttl_hours,
        )

    def resolve_key_file(self) -> Path:
        key_path = Path(self.google_key_file)
        if not key_path.is_absolute():
            root_candidate = (_ROOT_DIR / key_path).resolve()
            if root_candidate.exists():
                return root_candidate
            backend_candidate = (_BACKEND_DIR / key_path).resolve()
            if backend_candidate.exists():
                return backend_candidate
            return root_candidate
        return key_path

    def resolve_excel_file(self) -> Path:
        excel_path = Path(self.excel_file)
        if not excel_path.is_absolute():
            return (_ROOT_DIR / excel_path).resolve()
        return excel_path

    def resolve_auth_file(self) -> Path:
        auth_path = Path(self.auth_file)
        if not auth_path.is_absolute():
            return (_ROOT_DIR / auth_path).resolve()
        return auth_path


def today_ist() -> date:
    """Return the current calendar date in Asia/Kolkata."""
    return datetime.now(IST).date()


def now_ist_iso() -> str:
    """Return current timestamp as an ISO-8601 string in Asia/Kolkata (second precision)."""
    return datetime.now(IST).replace(microsecond=0).isoformat()


def format_date(value: date | None) -> str:
    """Format a date as YYYY-MM-DD, or empty string when None."""
    return value.isoformat() if value is not None else ""
