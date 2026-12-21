"""Idempotent script to create spreadsheet tabs, headers, and Stock formulas.

Usage (from project root):
    python backend/scripts/setup_sheet.py
"""

from __future__ import annotations

import sys
from pathlib import Path

# Allow running directly as `python backend/scripts/setup_sheet.py`
_BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.config import Settings  # noqa: E402
from app.repository import RepositoryError, setup_spreadsheet  # noqa: E402


def main() -> int:
    try:
        settings = Settings.from_env()
        actions = setup_spreadsheet(settings)
    except (RepositoryError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    print("Google Spreadsheet setup complete:")
    for action in actions:
        print(f"  - {action}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
