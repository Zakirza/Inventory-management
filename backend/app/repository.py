"""Single repository module containing ALL Google Sheets (gspread) access.

Business logic and API routes depend only on the ``InventoryRepository`` protocol,
so this module can later be replaced with a relational database implementation.
"""

from __future__ import annotations

import logging
import random
import threading
import time
from decimal import Decimal, InvalidOperation
from typing import Callable, Protocol, TypeVar

import gspread
from gspread.exceptions import APIError, WorksheetNotFound

from .config import Settings, format_date
from .models import Batch, Movement, Product, Supplier, decimal_to_str

logger = logging.getLogger(__name__)

T = TypeVar("T")

# Exact tab names and row-1 headers (order must match the spreadsheet exactly).
PRODUCTS_TAB = "Products"
SUPPLIERS_TAB = "Suppliers"
BATCHES_TAB = "Batches"
MOVEMENTS_TAB = "Movements"
STOCK_TAB = "Stock"
USERS_TAB = "Users"

PRODUCTS_HEADERS: tuple[str, ...] = (
    "sku",
    "name",
    "category",
    "unit",
    "pack_size",
    "hsn_code",
    "gst_rate",
    "selling_price",
    "reorder_level",
)
SUPPLIERS_HEADERS: tuple[str, ...] = (
    "supplier_id",
    "name",
    "phone",
    "gstin",
    "licence_no",
)
BATCHES_HEADERS: tuple[str, ...] = (
    "batch_id",
    "sku",
    "batch_no",
    "mfg_date",
    "expiry_date",
    "supplier_id",
    "cost_price",
)
MOVEMENTS_HEADERS: tuple[str, ...] = (
    "movement_id",
    "timestamp",
    "batch_id",
    "type",
    "qty",
    "unit_price",
    "user_email",
)
STOCK_HEADERS: tuple[str, ...] = (
    "batch_id",
    "current_qty",
)
USERS_HEADERS: tuple[str, ...] = (
    "email",
    "name",
    "role",
    "active",
)

TAB_HEADERS: dict[str, tuple[str, ...]] = {
    PRODUCTS_TAB: PRODUCTS_HEADERS,
    SUPPLIERS_TAB: SUPPLIERS_HEADERS,
    BATCHES_TAB: BATCHES_HEADERS,
    MOVEMENTS_TAB: MOVEMENTS_HEADERS,
    STOCK_TAB: STOCK_HEADERS,
    USERS_TAB: USERS_HEADERS,
}

# Formulas installed by setup_sheet.py (the app itself NEVER writes to Stock).
STOCK_FORMULAS: list[tuple[str, str]] = [
    ("A2", '=UNIQUE(FILTER(Batches!A2:A, Batches!A2:A<>""))'),
    (
        "B2",
        '=ARRAYFORMULA(IF(A2:A="", "", SUMIF(Movements!C2:C, A2:A, Movements!E2:E)))',
    ),
]


# ---------------------------------------------------------------------------
# Repository exceptions
# ---------------------------------------------------------------------------


class RepositoryError(RuntimeError):
    """Raised when reading from or writing to the backing store fails."""


class RateLimitError(RepositoryError):
    """Raised when Google Sheets rate limits persist after retries."""


class RecordNotFoundError(RepositoryError):
    """Raised when an update targets a record that does not exist."""


class DuplicateRecordError(RepositoryError):
    """Raised when inserting a record with an already-existing primary key."""


# ---------------------------------------------------------------------------
# Abstract interface (allows swapping Google Sheets for a database later)
# ---------------------------------------------------------------------------


class InventoryRepository(Protocol):
    def list_products(self) -> list[Product]: ...
    def add_product(self, product: Product) -> Product: ...
    def update_product(self, product: Product) -> Product: ...

    def list_suppliers(self) -> list[Supplier]: ...
    def add_supplier(self, supplier: Supplier) -> Supplier: ...
    def update_supplier(self, supplier: Supplier) -> Supplier: ...

    def list_batches(self) -> list[Batch]: ...
    def append_batches(self, batches: list[Batch]) -> None: ...

    def list_movements(self) -> list[Movement]: ...
    def append_movements(self, movements: list[Movement]) -> None: ...

    def invalidate_cache(self) -> None: ...
    def health_check(self) -> tuple[bool, str | None]: ...


# ---------------------------------------------------------------------------
# Row serialization helpers
# ---------------------------------------------------------------------------


def _cell(row: list[str], index: int) -> str:
    return row[index].strip() if index < len(row) and row[index] is not None else ""


def _parse_decimal(raw: str, default: str = "0") -> Decimal:
    text = raw.strip()
    if not text:
        return Decimal(default)
    try:
        return Decimal(text)
    except InvalidOperation as exc:
        raise RepositoryError(f"Invalid numeric value in sheet: {raw!r}") from exc


def _product_to_row(product: Product) -> list[str | float]:
    return [
        product.sku,
        product.name,
        product.category,
        product.unit,
        product.pack_size,
        product.hsn_code,
        _to_raw_number(product.gst_rate),
        _to_raw_number(product.selling_price),
        _to_raw_number(product.reorder_level),
    ]


def _row_to_product(row: list[str]) -> Product:
    return Product(
        sku=_cell(row, 0),
        name=_cell(row, 1),
        category=_cell(row, 2),  # type: ignore[arg-type]
        unit=_cell(row, 3),
        pack_size=_cell(row, 4),
        hsn_code=_cell(row, 5),
        gst_rate=_parse_decimal(_cell(row, 6)),
        selling_price=_parse_decimal(_cell(row, 7)),
        reorder_level=_parse_decimal(_cell(row, 8)),
    )


def _supplier_to_row(supplier: Supplier) -> list[str]:
    return [
        supplier.supplier_id,
        supplier.name,
        supplier.phone,
        supplier.gstin,
        supplier.licence_no,
    ]


def _row_to_supplier(row: list[str]) -> Supplier:
    return Supplier(
        supplier_id=_cell(row, 0),
        name=_cell(row, 1),
        phone=_cell(row, 2),
        gstin=_cell(row, 3),
        licence_no=_cell(row, 4),
    )


def _batch_to_row(batch: Batch) -> list[str | float]:
    return [
        batch.batch_id,
        batch.sku,
        batch.batch_no,
        format_date(batch.mfg_date),
        format_date(batch.expiry_date),
        batch.supplier_id,
        _to_raw_number(batch.cost_price),
    ]


def _row_to_batch(row: list[str]) -> Batch:
    return Batch(
        batch_id=_cell(row, 0),
        sku=_cell(row, 1),
        batch_no=_cell(row, 2),
        mfg_date=_cell(row, 3) or None,  # type: ignore[arg-type]
        expiry_date=_cell(row, 4) or None,  # type: ignore[arg-type]
        supplier_id=_cell(row, 5),
        cost_price=_parse_decimal(_cell(row, 6)),
    )


def _movement_to_row(movement: Movement) -> list[str | float]:
    return [
        movement.movement_id,
        movement.timestamp,
        movement.batch_id,
        movement.type,
        _to_raw_number(movement.qty),
        _to_raw_number(movement.unit_price),
        movement.user_email,
    ]


def _row_to_movement(row: list[str]) -> Movement:
    return Movement(
        movement_id=_cell(row, 0),
        timestamp=_cell(row, 1),
        batch_id=_cell(row, 2),
        type=_cell(row, 3),  # type: ignore[arg-type]
        qty=_parse_decimal(_cell(row, 4)),
        unit_price=_parse_decimal(_cell(row, 5)),
        user_email=_cell(row, 6),
    )


def _to_raw_number(value: Decimal) -> int | float:
    """Convert Decimal to int/float for Google Sheets RAW numeric storage.

    Using exact integers when possible avoids trailing '.0' artifacts while
    preserving numeric types so SUMIF formulas in the Stock tab evaluate cleanly.
    """
    text = decimal_to_str(value)
    if "." not in text:
        return int(text)
    return float(text)


# ---------------------------------------------------------------------------
# Google Sheets implementation
# ---------------------------------------------------------------------------


def _status_code_from_api_error(exc: APIError) -> int | None:
    response = getattr(exc, "response", None)
    if response is not None:
        code = getattr(response, "status_code", None)
        if isinstance(code, int):
            return code
    code = getattr(exc, "code", None)
    return code if isinstance(code, int) else None


def _is_retryable_status(status: int | None) -> bool:
    return status in (429, 500, 502, 503, 504)


def _col_letter(index_one_based: int) -> str:
    result = ""
    n = index_one_based
    while n > 0:
        n, rem = divmod(n - 1, 26)
        result = chr(65 + rem) + result
    return result


class GoogleSheetsRepository:
    """Google Sheets backed repository using gspread and a service account.

    - Caches tab reads with a configurable TTL and invalidates on writes.
    - Writes values strictly as ``RAW`` using batched API calls.
    - Retries rate-limit and transient 5xx errors with exponential backoff + jitter.
    - Never writes to the ``Stock`` or ``Users`` tabs.
    """

    def __init__(
        self,
        settings: Settings,
        *,
        max_retries: int = 5,
        base_backoff_seconds: float = 0.5,
    ) -> None:
        self._settings = settings
        self._max_retries = max_retries
        self._base_backoff = base_backoff_seconds
        self._client: gspread.Client | None = None
        self._spreadsheet: gspread.Spreadsheet | None = None
        self._worksheets: dict[str, gspread.Worksheet] = {}
        self._cache: dict[str, tuple[float, list[list[str]]]] = {}
        self._lock = threading.RLock()

    # -- Connection & retry helpers -----------------------------------------

    def _with_retry(self, operation_name: str, fn: Callable[[], T]) -> T:
        last_exc: Exception | None = None
        for attempt in range(self._max_retries):
            try:
                return fn()
            except APIError as exc:
                last_exc = exc
                status = _status_code_from_api_error(exc)
                if not _is_retryable_status(status) or attempt == self._max_retries - 1:
                    if status == 429:
                        raise RateLimitError(
                            f"Google Sheets rate limit exceeded during {operation_name}"
                        ) from exc
                    raise RepositoryError(
                        f"Google Sheets API error during {operation_name}: {exc}"
                    ) from exc
                delay = self._base_backoff * (2**attempt) + random.uniform(0, 0.25)
                logger.warning(
                    "Retrying %s after Google Sheets status %s (attempt %d/%d, sleep %.2fs)",
                    operation_name,
                    status,
                    attempt + 1,
                    self._max_retries,
                    delay,
                )
                time.sleep(delay)
        raise RepositoryError(
            f"Google Sheets operation failed after retries: {operation_name}"
        ) from last_exc

    def _get_spreadsheet(self) -> gspread.Spreadsheet:
        with self._lock:
            if self._spreadsheet is not None:
                return self._spreadsheet
            if not self._settings.google_key_file:
                raise RepositoryError("GOOGLE_KEY_FILE is not configured in .env")
            if not self._settings.sheet_id:
                raise RepositoryError("SHEET_ID is not configured in .env")
            key_path = self._settings.resolve_key_file()
            if not key_path.exists():
                raise RepositoryError(
                    f"Google service account key file not found: {key_path}"
                )

            def _open() -> gspread.Spreadsheet:
                client = gspread.service_account(filename=str(key_path))
                self._client = client
                return client.open_by_key(self._settings.sheet_id)

            self._spreadsheet = self._with_retry("open_spreadsheet", _open)
            return self._spreadsheet

    def _get_worksheet(self, tab_name: str) -> gspread.Worksheet:
        with self._lock:
            if tab_name in self._worksheets:
                return self._worksheets[tab_name]
            ss = self._get_spreadsheet()
            try:
                ws = self._with_retry(
                    f"open_worksheet:{tab_name}", lambda: ss.worksheet(tab_name)
                )
            except WorksheetNotFound as exc:
                raise RepositoryError(
                    f"Required tab {tab_name!r} is missing. Run scripts/setup_sheet.py first."
                ) from exc
            self._worksheets[tab_name] = ws
            return ws

    def _verify_headers(self, tab_name: str, header_row: list[str]) -> None:
        expected = TAB_HEADERS[tab_name]
        actual = tuple(cell.strip() for cell in header_row[: len(expected)])
        if actual != expected:
            raise RepositoryError(
                f"Header mismatch on tab {tab_name!r}: expected {list(expected)}, got {list(actual)}"
            )

    def _read_rows(self, tab_name: str, *, use_cache: bool = True) -> list[list[str]]:
        now = time.monotonic()
        with self._lock:
            if use_cache and self._settings.cache_ttl_seconds > 0:
                cached = self._cache.get(tab_name)
                if cached is not None:
                    ts, rows = cached
                    if (now - ts) < self._settings.cache_ttl_seconds:
                        return [list(r) for r in rows]

        ws = self._get_worksheet(tab_name)
        all_values = self._with_retry(
            f"read:{tab_name}",
            lambda: ws.get_all_values(value_render_option="FORMATTED_VALUE"),
        )
        if not all_values:
            raise RepositoryError(
                f"Tab {tab_name!r} is empty (missing row-1 headers). Run scripts/setup_sheet.py."
            )
        self._verify_headers(tab_name, all_values[0])
        data_rows = [
            row for row in all_values[1:] if any(str(cell).strip() for cell in row)
        ]
        with self._lock:
            self._cache[tab_name] = (time.monotonic(), data_rows)
        return [list(r) for r in data_rows]

    def _invalidate_tab(self, tab_name: str) -> None:
        with self._lock:
            self._cache.pop(tab_name, None)

    def invalidate_cache(self) -> None:
        with self._lock:
            self._cache.clear()

    def _append_rows(self, tab_name: str, rows: list[list[str | float]]) -> None:
        if not rows:
            return
        ws = self._get_worksheet(tab_name)
        try:
            self._with_retry(
                f"append_rows:{tab_name}",
                lambda: ws.append_rows(
                    rows,
                    value_input_option="RAW",
                    insert_data_option="INSERT_ROWS",
                ),
            )
        finally:
            self._invalidate_tab(tab_name)

    def _update_row_by_key(
        self,
        tab_name: str,
        key_value: str,
        row_values: list[str | float],
    ) -> None:
        ws = self._get_worksheet(tab_name)
        all_values = self._with_retry(
            f"read_for_update:{tab_name}",
            lambda: ws.get_all_values(value_render_option="FORMATTED_VALUE"),
        )
        if not all_values:
            raise RepositoryError(f"Tab {tab_name!r} is empty.")
        self._verify_headers(tab_name, all_values[0])

        target_row_num: int | None = None
        for idx, row in enumerate(all_values[1:], start=2):
            if _cell(row, 0) == key_value:
                target_row_num = idx
                break
        if target_row_num is None:
            raise RecordNotFoundError(
                f"Record with key {key_value!r} not found in {tab_name!r}"
            )

        end_col = _col_letter(len(TAB_HEADERS[tab_name]))
        cell_range = f"A{target_row_num}:{end_col}{target_row_num}"
        try:
            self._with_retry(
                f"batch_update:{tab_name}",
                lambda: ws.batch_update(
                    [{"range": cell_range, "values": [row_values]}],
                    value_input_option="RAW",
                ),
            )
        finally:
            self._invalidate_tab(tab_name)

    # -- Products -----------------------------------------------------------

    def list_products(self) -> list[Product]:
        return [_row_to_product(row) for row in self._read_rows(PRODUCTS_TAB)]

    def add_product(self, product: Product) -> Product:
        existing = self._read_rows(PRODUCTS_TAB, use_cache=False)
        if any(_cell(r, 0) == product.sku for r in existing):
            raise DuplicateRecordError(f"Product SKU {product.sku!r} already exists")
        self._append_rows(PRODUCTS_TAB, [_product_to_row(product)])
        return product

    def update_product(self, product: Product) -> Product:
        self._update_row_by_key(PRODUCTS_TAB, product.sku, _product_to_row(product))
        return product

    # -- Suppliers ----------------------------------------------------------

    def list_suppliers(self) -> list[Supplier]:
        return [_row_to_supplier(row) for row in self._read_rows(SUPPLIERS_TAB)]

    def add_supplier(self, supplier: Supplier) -> Supplier:
        existing = self._read_rows(SUPPLIERS_TAB, use_cache=False)
        if any(_cell(r, 0) == supplier.supplier_id for r in existing):
            raise DuplicateRecordError(
                f"Supplier ID {supplier.supplier_id!r} already exists"
            )
        self._append_rows(SUPPLIERS_TAB, [_supplier_to_row(supplier)])
        return supplier

    def update_supplier(self, supplier: Supplier) -> Supplier:
        self._update_row_by_key(
            SUPPLIERS_TAB, supplier.supplier_id, _supplier_to_row(supplier)
        )
        return supplier

    # -- Batches ------------------------------------------------------------

    def list_batches(self) -> list[Batch]:
        return [_row_to_batch(row) for row in self._read_rows(BATCHES_TAB)]

    def append_batches(self, batches: list[Batch]) -> None:
        self._append_rows(BATCHES_TAB, [_batch_to_row(b) for b in batches])

    # -- Movements (append-only) --------------------------------------------

    def list_movements(self) -> list[Movement]:
        return [_row_to_movement(row) for row in self._read_rows(MOVEMENTS_TAB)]

    def append_movements(self, movements: list[Movement]) -> None:
        self._append_rows(MOVEMENTS_TAB, [_movement_to_row(m) for m in movements])

    # -- Health -------------------------------------------------------------

    def health_check(self) -> tuple[bool, str | None]:
        try:
            ss = self._get_spreadsheet()
            existing_titles = {
                ws.title
                for ws in self._with_retry("list_worksheets", ss.worksheets)
            }
            missing = [name for name in TAB_HEADERS if name not in existing_titles]
            if missing:
                return False, f"Missing tabs: {', '.join(missing)}"
            return True, None
        except Exception as exc:
            return False, str(exc)


# ---------------------------------------------------------------------------
# Spreadsheet setup helper (used by scripts/setup_sheet.py only)
# ---------------------------------------------------------------------------


def setup_spreadsheet(settings: Settings) -> list[str]:
    """Create missing tabs, write exact row-1 headers, and install Stock formulas.

    Safe to re-run: existing tabs with matching headers are left untouched.
    Refuses to overwrite mismatched headers.
    """
    if not settings.google_key_file:
        raise RepositoryError("GOOGLE_KEY_FILE is not configured in .env")
    if not settings.sheet_id:
        raise RepositoryError("SHEET_ID is not configured in .env")
    key_path = settings.resolve_key_file()
    if not key_path.exists():
        raise RepositoryError(f"Google service account key file not found: {key_path}")

    client = gspread.service_account(filename=str(key_path))
    spreadsheet = client.open_by_key(settings.sheet_id)
    existing = {ws.title: ws for ws in spreadsheet.worksheets()}
    actions: list[str] = []

    for tab_name, headers in TAB_HEADERS.items():
        if tab_name not in existing:
            ws = spreadsheet.add_worksheet(
                title=tab_name,
                rows=1000,
                cols=max(len(headers), 6),
            )
            ws.update(
                range_name="A1",
                values=[list(headers)],
                value_input_option="RAW",
            )
            ws.freeze(rows=1)
            existing[tab_name] = ws
            actions.append(f"Created tab '{tab_name}' with headers {list(headers)}")
        else:
            ws = existing[tab_name]
            row1 = ws.row_values(1)
            if not any(cell.strip() for cell in row1):
                ws.update(
                    range_name="A1",
                    values=[list(headers)],
                    value_input_option="RAW",
                )
                ws.freeze(rows=1)
                actions.append(f"Wrote headers to empty tab '{tab_name}'")
            else:
                actual = tuple(cell.strip() for cell in row1[: len(headers)])
                if actual != headers:
                    raise RepositoryError(
                        f"Header mismatch on existing tab '{tab_name}': "
                        f"expected {list(headers)}, found {list(actual)}"
                    )
                actions.append(f"Verified tab '{tab_name}' headers")

    # Install read-only formulas in Stock tab (USER_ENTERED only inside setup script).
    stock_ws = existing[STOCK_TAB]
    a2_val = stock_ws.acell("A2", value_render_option="FORMULA").value
    b2_val = stock_ws.acell("B2", value_render_option="FORMULA").value
    updates = []
    for cell_ref, formula in STOCK_FORMULAS:
        current = a2_val if cell_ref == "A2" else b2_val
        if not current:
            updates.append({"range": cell_ref, "values": [[formula]]})
    if updates:
        stock_ws.batch_update(updates, value_input_option="USER_ENTERED")
        actions.append("Installed Stock tab formulas in A2 and B2")
    else:
        actions.append("Stock tab formulas already present")

    return actions
