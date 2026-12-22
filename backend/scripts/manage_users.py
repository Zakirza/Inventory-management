"""Simple CLI to add users or set/reset passwords.

Examples (from project root):
    backend\\.venv\\Scripts\\python.exe backend\\scripts\\manage_users.py add ravi@local ravi staff mypass123
    backend\\.venv\\Scripts\\python.exe backend\\scripts\\manage_users.py passwd admin@local newpass456
"""

from __future__ import annotations

import sys
from pathlib import Path

_BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.auth import PasswordStore  # noqa: E402
from app.config import Settings  # noqa: E402
from app.models import User  # noqa: E402
from app.repository import DuplicateRecordError, ExcelRepository, GoogleSheetsRepository  # noqa: E402


def _get_repo(settings: Settings):
    if settings.storage_backend == "excel":
        return ExcelRepository(settings.resolve_excel_file())
    return GoogleSheetsRepository(settings)


def main() -> int:
    if len(sys.argv) < 2:
        print("Usage: manage_users.py add <email> <name> <admin|staff|viewer> <password>")
        print("       manage_users.py passwd <email> <new_password>")
        return 1

    settings = Settings.from_env()
    pw_store = PasswordStore(settings.resolve_auth_file())
    cmd = sys.argv[1].lower()

    if cmd == "add" and len(sys.argv) == 6:
        email, name, role, password = sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
        repo = _get_repo(settings)
        user = User(email=email, name=name, role=role, active=True)  # type: ignore[arg-type]
        try:
            repo.add_user(user)
            print(f"Added user {user.email} ({user.name}, {user.role}) to Users tab.")
        except DuplicateRecordError:
            print(f"User {user.email} already exists in Users tab; updating password only.")
        pw_store.set_password(user.email, password, overwrite=True)
        print(f"Password set for {user.email} in {settings.resolve_auth_file()}.")
        return 0

    if cmd == "passwd" and len(sys.argv) == 4:
        email, new_password = sys.argv[2], sys.argv[3]
        pw_store.set_password(email, new_password, overwrite=True)
        print(f"Password updated for {email.strip().lower()}.")
        return 0

    print("Invalid arguments.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
