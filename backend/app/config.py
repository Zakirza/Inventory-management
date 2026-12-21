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
    default_user_email: str = "dealer@local"
    cache_ttl_seconds: float = 15.0
    cors_origins: tuple[str, ...] = (
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    )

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

        return cls(
            google_key_file=os.getenv("GOOGLE_KEY_FILE", "").strip(),
            sheet_id=os.getenv("SHEET_ID", "").strip(),
            default_user_email=os.getenv("DEFAULT_USER_EMAIL", "dealer@local").strip()
            or "dealer@local",
            cache_ttl_seconds=ttl,
            cors_origins=origins,
        )

    def resolve_key_file(self) -> Path:
        key_path = Path(self.google_key_file)
        if not key_path.is_absolute():
            root_candidate = _ROOT_DIR / key_path
            if root_candidate.exists():
                return root_candidate
            return (_BACKEND_DIR / key_path).resolve()
        return key_path


def today_ist() -> date:
    """Return the current calendar date in Asia/Kolkata."""
    return datetime.now(IST).date()


def now_ist_iso() -> str:
    """Return current timestamp as an ISO-8601 string in Asia/Kolkata (second precision)."""
    return datetime.now(IST).replace(microsecond=0).isoformat()


def format_date(value: date | None) -> str:
    """Format a date as YYYY-MM-DD, or empty string when None."""
    return value.isoformat() if value is not None else ""
