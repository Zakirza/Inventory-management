"""Simple username/email + password auth using Python stdlib only.

Passwords are stored hashed with scrypt in a separate local JSON file so the
``Users`` tab keeps its exact 4 columns (email, name, role, active).
Sessions use an HMAC-SHA256 signed HttpOnly cookie.
"""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import tempfile
import threading
import time
from pathlib import Path

from .models import User

SESSION_COOKIE_NAME = "agristock_session"
_SCRYPT_N = 16384
_SCRYPT_R = 8
_SCRYPT_P = 1


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
    )
    salt_b64 = base64.b64encode(salt).decode("ascii")
    digest_b64 = base64.b64encode(digest).decode("ascii")
    return f"scrypt${salt_b64}${digest_b64}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        scheme, salt_b64, digest_b64 = stored_hash.split("$", 2)
        if scheme != "scrypt":
            return False
        salt = base64.b64decode(salt_b64.encode("ascii"))
        expected = base64.b64decode(digest_b64.encode("ascii"))
    except (ValueError, TypeError):
        return False

    actual = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=_SCRYPT_N,
        r=_SCRYPT_R,
        p=_SCRYPT_P,
    )
    return hmac.compare_digest(actual, expected)


class PasswordStore:
    """Stores scrypt password hashes keyed by lowercase user email."""

    def __init__(self, path: Path) -> None:
        self._path = path.resolve()
        self._lock = threading.Lock()

    def _load(self) -> dict[str, str]:
        if not self._path.exists():
            return {}
        try:
            raw = json.loads(self._path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return {}
        if not isinstance(raw, dict):
            return {}
        return {str(k).strip().lower(): str(v) for k, v in raw.items()}

    def _save(self, data: dict[str, str]) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(
            prefix=".auth_", suffix=".json", dir=str(self._path.parent)
        )
        os.close(fd)
        tmp_path = Path(tmp_name)
        try:
            tmp_path.write_text(json.dumps(data, indent=2, sort_keys=True), encoding="utf-8")
            os.replace(tmp_path, self._path)
        except Exception:
            if tmp_path.exists():
                try:
                    tmp_path.unlink()
                except OSError:
                    pass
            raise

    def has_password(self, email: str) -> bool:
        with self._lock:
            return email.strip().lower() in self._load()

    def set_password(self, email: str, password: str, *, overwrite: bool = True) -> bool:
        key = email.strip().lower()
        with self._lock:
            data = self._load()
            if not overwrite and key in data:
                return False
            data[key] = hash_password(password)
            self._save(data)
            return True

    def verify(self, email: str, password: str) -> bool:
        key = email.strip().lower()
        with self._lock:
            stored = self._load().get(key)
        if not stored:
            return False
        return verify_password(password, stored)


class SessionManager:
    """Signs and verifies stateless session tokens with HMAC-SHA256."""

    def __init__(self, secret: str, ttl_hours: int = 12) -> None:
        self._secret = (secret or secrets.token_urlsafe(32)).encode("utf-8")
        self._ttl_seconds = max(60, ttl_hours * 3600)

    def create_token(self, user: User) -> str:
        payload = {
            "email": user.email,
            "name": user.name,
            "role": user.role,
            "exp": int(time.time()) + self._ttl_seconds,
        }
        body = base64.urlsafe_b64encode(
            json.dumps(payload, separators=(",", ":")).encode("utf-8")
        ).rstrip(b"=")
        sig = hmac.new(self._secret, body, hashlib.sha256).digest()
        sig_b64 = base64.urlsafe_b64encode(sig).rstrip(b"=")
        return f"{body.decode('ascii')}.{sig_b64.decode('ascii')}"

    def verify_token(self, token: str | None) -> dict[str, str] | None:
        if not token or "." not in token:
            return None
        body_str, sig_str = token.split(".", 1)
        body_bytes = body_str.encode("ascii")
        expected_sig = base64.urlsafe_b64encode(
            hmac.new(self._secret, body_bytes, hashlib.sha256).digest()
        ).rstrip(b"=").decode("ascii")
        if not hmac.compare_digest(sig_str, expected_sig):
            return None
        padded = body_str + "=" * (-len(body_str) % 4)
        try:
            payload = json.loads(base64.urlsafe_b64decode(padded).decode("utf-8"))
        except (ValueError, json.JSONDecodeError):
            return None
        if not isinstance(payload, dict):
            return None
        exp = payload.get("exp")
        if not isinstance(exp, int) or exp < int(time.time()):
            return None
        email = str(payload.get("email", "")).strip().lower()
        name = str(payload.get("name", "")).strip()
        role = str(payload.get("role", "")).strip().lower()
        if not email or role not in ("admin", "staff", "viewer"):
            return None
        return {"email": email, "name": name or email, "role": role}
