"""Core inventory business logic, completely decoupled from FastAPI and gspread."""

from __future__ import annotations

import csv
import io
import re
import threading
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal
from typing import Callable

from .config import format_date, now_ist_iso, today_ist
from .models import (
    AdjustmentRequest,
    AdjustmentResult,
    Batch,
    BatchStockView,
    DashboardSummary,
    ExpiryStatus,
    Movement,
    MovementType,
    Product,
    ProductStockSummary,
    ProductUpdate,
    PurchaseRequest,
    PurchaseResult,
    ReportType,
    SaleAllocation,
    SaleLineRequest,
    SalePreviewResult,
    SaleRequest,
    SaleResult,
    Supplier,
    SupplierCreate,
    SupplierUpdate,
    User,
    decimal_to_str,
    quantize_price,
    quantize_qty,
)
from .repository import (
    DuplicateRecordError,
    InventoryRepository,
    RecordNotFoundError,
    RepositoryError,
)

EXPIRING_SOON_DAYS = 90
_REQUEST_ID_RE = re.compile(r"^[A-Za-z0-9._-]+$")
_SUPPLIER_ID_SLUG_RE = re.compile(r"[^A-Z0-9]+")


# ---------------------------------------------------------------------------
# Service-level domain exceptions
# ---------------------------------------------------------------------------


class ServiceError(Exception):
    """Base class for business logic errors."""


class ValidationError(ServiceError):
    """Invalid input or business rule violation (HTTP 400)."""


class NotFoundError(ServiceError):
    """Referenced entity does not exist (HTTP 404)."""


class ConflictError(ServiceError):
    """Duplicate key, insufficient stock, or negative stock attempt (HTTP 409)."""


class PartialWriteError(ServiceError):
    """Purchase wrote batches but failed while writing movements (HTTP 502)."""

    def __init__(self, message: str, *, request_id: str) -> None:
        super().__init__(message)
        self.request_id = request_id


# ---------------------------------------------------------------------------
# Pure helper functions
# ---------------------------------------------------------------------------


def _validate_request_id(request_id: str) -> str:
    cleaned = request_id.strip()
    if not cleaned:
        raise ValidationError("request_id is required")
    if not _REQUEST_ID_RE.match(cleaned):
        raise ValidationError(
            "request_id may only contain letters, digits, '.', '_' and '-'"
        )
    return cleaned


def _movement_prefix(request_id: str) -> str:
    return f"REQ::{request_id}::"


def _batch_id_for_purchase_line(request_id: str, line_index: int) -> str:
    return f"BAT::{request_id}::L{line_index}"


def _movement_id_for(request_id: str, line_index: int, split_index: int) -> str:
    return f"REQ::{request_id}::L{line_index}::S{split_index}"


def _expiry_status_for(
    expiry_date: date | None, today: date, expiring_soon_days: int = EXPIRING_SOON_DAYS
) -> tuple[ExpiryStatus, int | None]:
    if expiry_date is None:
        return "no_expiry", None
    days_left = (expiry_date - today).days
    if days_left < 0:
        return "expired", days_left
    if days_left <= expiring_soon_days:
        return "expiring_soon", days_left
    return "ok", days_left


def compute_batch_quantities(movements: list[Movement]) -> dict[str, Decimal]:
    """Compute current stock per batch_id strictly as sum of signed movement qty."""
    totals: dict[str, Decimal] = defaultdict(lambda: Decimal("0"))
    for mv in movements:
        totals[mv.batch_id] += mv.qty
    return {batch_id: quantize_qty(qty) for batch_id, qty in totals.items()}


def _fefo_sort_key(batch: Batch) -> tuple[bool, date, date, str]:
    """First-expiry-first-out, no expiry last, deterministic tie-breakers."""
    return (
        batch.expiry_date is None,
        batch.expiry_date or date.max,
        batch.mfg_date or date.max,
        batch.batch_id,
    )


def _generate_supplier_id(name: str, existing_ids: set[str]) -> str:
    slug = _SUPPLIER_ID_SLUG_RE.sub("", name.upper())[:6] or "SUP"
    counter = 1
    while True:
        candidate = f"SUP-{slug}-{counter:03d}"
        if candidate not in existing_ids:
            return candidate
        counter += 1


# ---------------------------------------------------------------------------
# InventoryService
# ---------------------------------------------------------------------------


class InventoryService:
    """Thread-safe inventory service. Run with a single backend worker process."""

    def __init__(
        self,
        repository: InventoryRepository,
        *,
        user_email: str = "dealer@local",
        today_provider: Callable[[], date] = today_ist,
        now_provider: Callable[[], str] = now_ist_iso,
        expiring_soon_days: int = EXPIRING_SOON_DAYS,
    ) -> None:
        self._repo = repository
        self._user_email = user_email
        self._today = today_provider
        self._now_iso = now_provider
        self._expiring_soon_days = expiring_soon_days
        self._lock = threading.Lock()

    # -- Health -------------------------------------------------------------

    def health_check(self) -> tuple[bool, str | None]:
        return self._repo.health_check()

    def find_active_user(self, username_or_email: str) -> User | None:
        target = username_or_email.strip().lower()
        if not target:
            return None
        for user in self._repo.list_users():
            if not user.active:
                continue
            if user.email.lower() == target or user.name.strip().lower() == target:
                return user
        return None

    # -- Products -----------------------------------------------------------

    def list_products(
        self, *, category: str | None = None, search: str | None = None
    ) -> list[Product]:
        products = self._repo.list_products()
        if category:
            cat = category.strip().lower()
            products = [p for p in products if p.category == cat]
        if search:
            q = search.strip().lower()
            products = [
                p
                for p in products
                if q in p.sku.lower()
                or q in p.name.lower()
                or q in p.hsn_code.lower()
            ]
        return sorted(products, key=lambda p: (p.category, p.name.lower(), p.sku))

    def create_product(self, product: Product) -> Product:
        with self._lock:
            normalized = product.model_copy(
                update={
                    "gst_rate": quantize_price(product.gst_rate),
                    "selling_price": quantize_price(product.selling_price),
                    "reorder_level": quantize_qty(product.reorder_level),
                }
            )
            try:
                return self._repo.add_product(normalized)
            except DuplicateRecordError as exc:
                raise ConflictError(str(exc)) from exc

    def update_product(self, sku: str, payload: ProductUpdate) -> Product:
        with self._lock:
            updated = Product(
                sku=sku.strip(),
                name=payload.name,
                category=payload.category,
                unit=payload.unit,
                pack_size=payload.pack_size,
                hsn_code=payload.hsn_code,
                gst_rate=quantize_price(payload.gst_rate),
                selling_price=quantize_price(payload.selling_price),
                reorder_level=quantize_qty(payload.reorder_level),
            )
            try:
                return self._repo.update_product(updated)
            except RecordNotFoundError as exc:
                raise NotFoundError(str(exc)) from exc

    # -- Suppliers ----------------------------------------------------------

    def list_suppliers(self, *, search: str | None = None) -> list[Supplier]:
        suppliers = self._repo.list_suppliers()
        if search:
            q = search.strip().lower()
            suppliers = [
                s
                for s in suppliers
                if q in s.supplier_id.lower()
                or q in s.name.lower()
                or q in s.phone.lower()
                or q in s.gstin.lower()
                or q in s.licence_no.lower()
            ]
        return sorted(suppliers, key=lambda s: (s.name.lower(), s.supplier_id))

    def create_supplier(self, payload: SupplierCreate) -> Supplier:
        with self._lock:
            existing = self._repo.list_suppliers()
            existing_ids = {s.supplier_id for s in existing}
            supplier_id = (
                payload.supplier_id.strip()
                if payload.supplier_id and payload.supplier_id.strip()
                else _generate_supplier_id(payload.name, existing_ids)
            )
            supplier = Supplier(
                supplier_id=supplier_id,
                name=payload.name,
                phone=payload.phone,
                gstin=payload.gstin,
                licence_no=payload.licence_no,
            )
            try:
                return self._repo.add_supplier(supplier)
            except DuplicateRecordError as exc:
                raise ConflictError(str(exc)) from exc

    def update_supplier(self, supplier_id: str, payload: SupplierUpdate) -> Supplier:
        with self._lock:
            updated = Supplier(
                supplier_id=supplier_id.strip(),
                name=payload.name,
                phone=payload.phone,
                gstin=payload.gstin,
                licence_no=payload.licence_no,
            )
            try:
                return self._repo.update_supplier(updated)
            except RecordNotFoundError as exc:
                raise NotFoundError(str(exc)) from exc

    # -- Stock views & dashboard --------------------------------------------

    def _build_batch_stock_views(
        self,
        products: list[Product],
        suppliers: list[Supplier],
        batches: list[Batch],
        movements: list[Movement],
        today: date,
    ) -> list[BatchStockView]:
        product_map = {p.sku: p for p in products}
        supplier_map = {s.supplier_id: s for s in suppliers}
        qty_map = compute_batch_quantities(movements)

        views: list[BatchStockView] = []
        for batch in batches:
            product = product_map.get(batch.sku)
            supplier = supplier_map.get(batch.supplier_id)
            if product is None:
                continue
            status, days_left = _expiry_status_for(
                batch.expiry_date, today, self._expiring_soon_days
            )
            views.append(
                BatchStockView(
                    batch_id=batch.batch_id,
                    sku=batch.sku,
                    product_name=product.name,
                    category=product.category,
                    unit=product.unit,
                    pack_size=product.pack_size,
                    batch_no=batch.batch_no,
                    supplier_id=batch.supplier_id,
                    supplier_name=supplier.name if supplier else batch.supplier_id,
                    mfg_date=batch.mfg_date,
                    expiry_date=batch.expiry_date,
                    cost_price=quantize_price(batch.cost_price),
                    selling_price=quantize_price(product.selling_price),
                    current_qty=qty_map.get(batch.batch_id, Decimal("0")),
                    days_to_expiry=days_left,
                    expiry_status=status,
                )
            )

        views.sort(
            key=lambda v: (
                v.expiry_date is None,
                v.expiry_date or date.max,
                v.product_name.lower(),
                v.batch_id,
            )
        )
        return views

    def get_batch_stock(
        self,
        *,
        sku: str | None = None,
        category: str | None = None,
        supplier_id: str | None = None,
        status: ExpiryStatus | None = None,
        include_zero: bool = False,
    ) -> list[BatchStockView]:
        products = self._repo.list_products()
        suppliers = self._repo.list_suppliers()
        batches = self._repo.list_batches()
        movements = self._repo.list_movements()
        views = self._build_batch_stock_views(
            products, suppliers, batches, movements, self._today()
        )
        if not include_zero:
            views = [v for v in views if v.current_qty > 0]
        if sku:
            sku_clean = sku.strip().lower()
            views = [v for v in views if v.sku.lower() == sku_clean]
        if category:
            cat_clean = category.strip().lower()
            views = [v for v in views if v.category == cat_clean]
        if supplier_id:
            sup_clean = supplier_id.strip().lower()
            views = [v for v in views if v.supplier_id.lower() == sup_clean]
        if status:
            views = [v for v in views if v.expiry_status == status]
        return views

    def get_stock_summary(
        self, *, category: str | None = None, search: str | None = None
    ) -> list[ProductStockSummary]:
        products = self.list_products(category=category, search=search)
        suppliers = self._repo.list_suppliers()
        batches = self._repo.list_batches()
        movements = self._repo.list_movements()
        today = self._today()
        batch_views = self._build_batch_stock_views(
            products, suppliers, batches, movements, today
        )

        grouped: dict[str, list[BatchStockView]] = defaultdict(list)
        for view in batch_views:
            if view.current_qty > 0:
                grouped[view.sku].append(view)

        summaries: list[ProductStockSummary] = []
        for product in products:
            sku_batches = grouped.get(product.sku, [])
            total_qty = sum((b.current_qty for b in sku_batches), Decimal("0"))
            expired_qty = sum(
                (b.current_qty for b in sku_batches if b.expiry_status == "expired"),
                Decimal("0"),
            )
            expiring_soon_qty = sum(
                (
                    b.current_qty
                    for b in sku_batches
                    if b.expiry_status == "expiring_soon"
                ),
                Decimal("0"),
            )
            sellable_qty = total_qty - expired_qty
            summaries.append(
                ProductStockSummary(
                    sku=product.sku,
                    name=product.name,
                    category=product.category,
                    unit=product.unit,
                    pack_size=product.pack_size,
                    hsn_code=product.hsn_code,
                    gst_rate=quantize_price(product.gst_rate),
                    selling_price=quantize_price(product.selling_price),
                    reorder_level=quantize_qty(product.reorder_level),
                    total_qty=quantize_qty(total_qty),
                    sellable_qty=quantize_qty(sellable_qty),
                    expired_qty=quantize_qty(expired_qty),
                    expiring_soon_qty=quantize_qty(expiring_soon_qty),
                    batch_count=len(sku_batches),
                    low_stock=sellable_qty <= product.reorder_level,
                )
            )
        return summaries

    def get_dashboard(self) -> DashboardSummary:
        products = self._repo.list_products()
        suppliers = self._repo.list_suppliers()
        batches = self._repo.list_batches()
        movements = self._repo.list_movements()
        today = self._today()

        batch_views = self._build_batch_stock_views(
            products, suppliers, batches, movements, today
        )
        positive_batches = [b for b in batch_views if b.current_qty > 0]
        expired = [b for b in positive_batches if b.expiry_status == "expired"]
        expiring_soon = [
            b for b in positive_batches if b.expiry_status == "expiring_soon"
        ]

        grouped: dict[str, list[BatchStockView]] = defaultdict(list)
        for b in positive_batches:
            grouped[b.sku].append(b)

        low_stock_items: list[ProductStockSummary] = []
        for product in sorted(products, key=lambda p: (p.name.lower(), p.sku)):
            sku_batches = grouped.get(product.sku, [])
            total_qty = sum((b.current_qty for b in sku_batches), Decimal("0"))
            expired_qty = sum(
                (b.current_qty for b in sku_batches if b.expiry_status == "expired"),
                Decimal("0"),
            )
            expiring_soon_qty = sum(
                (
                    b.current_qty
                    for b in sku_batches
                    if b.expiry_status == "expiring_soon"
                ),
                Decimal("0"),
            )
            sellable_qty = total_qty - expired_qty
            if sellable_qty <= product.reorder_level:
                low_stock_items.append(
                    ProductStockSummary(
                        sku=product.sku,
                        name=product.name,
                        category=product.category,
                        unit=product.unit,
                        pack_size=product.pack_size,
                        hsn_code=product.hsn_code,
                        gst_rate=quantize_price(product.gst_rate),
                        selling_price=quantize_price(product.selling_price),
                        reorder_level=quantize_qty(product.reorder_level),
                        total_qty=quantize_qty(total_qty),
                        sellable_qty=quantize_qty(sellable_qty),
                        expired_qty=quantize_qty(expired_qty),
                        expiring_soon_qty=quantize_qty(expiring_soon_qty),
                        batch_count=len(sku_batches),
                        low_stock=True,
                    )
                )

        return DashboardSummary(
            as_of_date=today,
            total_products=len(products),
            total_suppliers=len(suppliers),
            low_stock_count=len(low_stock_items),
            expired_batch_count=len(expired),
            expiring_soon_count=len(expiring_soon),
            low_stock_items=low_stock_items,
            expired_batches=expired,
            expiring_soon_batches=expiring_soon,
        )

    # -- Purchases (with idempotency & partial-failure recovery) ------------

    def record_purchase(
        self, request: PurchaseRequest, *, user_email: str | None = None
    ) -> PurchaseResult:
        request_id = _validate_request_id(request.request_id)
        actor_email = (user_email or self._user_email).strip() or self._user_email
        with self._lock:
            products = {p.sku: p for p in self._repo.list_products()}
            suppliers = {s.supplier_id: s for s in self._repo.list_suppliers()}
            existing_batches = self._repo.list_batches()
            existing_movements = self._repo.list_movements()

            if request.supplier_id not in suppliers:
                raise NotFoundError(f"Supplier {request.supplier_id!r} not found")

            # Validate every line before writing anything.
            for idx, line in enumerate(request.lines):
                if line.sku not in products:
                    raise NotFoundError(
                        f"Line {idx + 1}: Product SKU {line.sku!r} not found"
                    )
                if line.qty <= 0:
                    raise ValidationError(f"Line {idx + 1}: qty must be greater than 0")
                if line.mfg_date and line.expiry_date and line.expiry_date < line.mfg_date:
                    raise ValidationError(
                        f"Line {idx + 1}: expiry_date cannot be before mfg_date"
                    )

            timestamp = self._now_iso()
            planned_batches: list[Batch] = []
            planned_movements: list[Movement] = []
            for idx, line in enumerate(request.lines):
                batch_id = _batch_id_for_purchase_line(request_id, idx)
                movement_id = _movement_id_for(request_id, idx, 0)
                qty = quantize_qty(line.qty)
                cost = quantize_price(line.cost_price)
                planned_batches.append(
                    Batch(
                        batch_id=batch_id,
                        sku=line.sku,
                        batch_no=line.batch_no,
                        mfg_date=line.mfg_date,
                        expiry_date=line.expiry_date,
                        supplier_id=request.supplier_id,
                        cost_price=cost,
                    )
                )
                planned_movements.append(
                    Movement(
                        movement_id=movement_id,
                        timestamp=timestamp,
                        batch_id=batch_id,
                        type="purchase",
                        qty=qty,
                        unit_price=cost,
                        user_email=actor_email,
                    )
                )

            existing_batch_map = {b.batch_id: b for b in existing_batches}
            existing_movement_map = {m.movement_id: m for m in existing_movements}

            # Complete duplicate check: all planned movements already exist.
            if all(m.movement_id in existing_movement_map for m in planned_movements):
                return PurchaseResult(
                    request_id=request_id,
                    duplicate=True,
                    recovered=False,
                    batches=[
                        existing_batch_map.get(b.batch_id, b) for b in planned_batches
                    ],
                    movements=[
                        existing_movement_map[m.movement_id] for m in planned_movements
                    ],
                )

            # Determine what is missing (handles partial failure where batches were written
            # in an earlier attempt, but movements failed).
            batches_to_write = [
                b for b in planned_batches if b.batch_id not in existing_batch_map
            ]
            movements_to_write = [
                m for m in planned_movements if m.movement_id not in existing_movement_map
            ]
            is_recovery = len(batches_to_write) < len(planned_batches) or len(
                movements_to_write
            ) < len(planned_movements)

            if batches_to_write:
                self._repo.append_batches(batches_to_write)

            if movements_to_write:
                try:
                    self._repo.append_movements(movements_to_write)
                except RepositoryError as exc:
                    self._repo.invalidate_cache()
                    raise PartialWriteError(
                        "Purchase batches were written, but recording stock movements failed. "
                        f"Retry with the same request_id ({request_id!r}) to finish safely "
                        "without creating duplicate batches.",
                        request_id=request_id,
                    ) from exc

            final_batches = [
                existing_batch_map.get(b.batch_id, b) for b in planned_batches
            ]
            final_movements = [
                existing_movement_map.get(m.movement_id, m) for m in planned_movements
            ]
            return PurchaseResult(
                request_id=request_id,
                duplicate=False,
                recovered=is_recovery,
                batches=final_batches,
                movements=final_movements,
            )

    # -- Sales (FEFO allocation + validation) -------------------------------

    def _plan_fefo_allocations(
        self,
        lines: list[SaleLineRequest],
        products: dict[str, Product],
        batches: list[Batch],
        movements: list[Movement],
        today: date,
    ) -> list[SaleAllocation]:
        qty_map = compute_batch_quantities(movements)
        # Mutable copy so multiple lines for the same SKU share stock accurately.
        remaining_by_batch: dict[str, Decimal] = dict(qty_map)

        batches_by_sku: dict[str, list[Batch]] = defaultdict(list)
        for batch in batches:
            batches_by_sku[batch.sku].append(batch)
        for sku_batches in batches_by_sku.values():
            sku_batches.sort(key=_fefo_sort_key)

        allocations: list[SaleAllocation] = []
        for line_idx, line in enumerate(lines):
            product = products.get(line.sku)
            if product is None:
                raise NotFoundError(
                    f"Line {line_idx + 1}: Product SKU {line.sku!r} not found"
                )
            if line.qty <= 0:
                raise ValidationError(
                    f"Line {line_idx + 1}: qty must be greater than 0"
                )
            unit_price = quantize_price(
                line.unit_price if line.unit_price is not None else product.selling_price
            )
            needed = quantize_qty(line.qty)

            eligible = [
                b
                for b in batches_by_sku.get(line.sku, [])
                if (b.expiry_date is None or b.expiry_date >= today)
                and remaining_by_batch.get(b.batch_id, Decimal("0")) > 0
            ]
            available_total = sum(
                (remaining_by_batch.get(b.batch_id, Decimal("0")) for b in eligible),
                Decimal("0"),
            )
            if needed > available_total:
                raise ConflictError(
                    f"Line {line_idx + 1}: Insufficient non-expired stock for SKU "
                    f"{line.sku!r} ({product.name}). Requested {decimal_to_str(needed)}, "
                    f"available {decimal_to_str(quantize_qty(available_total))}."
                )

            left_to_allocate = needed
            for batch in eligible:
                if left_to_allocate <= 0:
                    break
                avail = remaining_by_batch[batch.batch_id]
                take = min(avail, left_to_allocate)
                take = quantize_qty(take)
                remaining_by_batch[batch.batch_id] = quantize_qty(avail - take)
                left_to_allocate = quantize_qty(left_to_allocate - take)
                allocations.append(
                    SaleAllocation(
                        line_index=line_idx,
                        sku=line.sku,
                        product_name=product.name,
                        batch_id=batch.batch_id,
                        batch_no=batch.batch_no,
                        expiry_date=batch.expiry_date,
                        qty=take,
                        unit_price=unit_price,
                        line_total=quantize_price(take * unit_price),
                    )
                )

        return allocations

    def preview_sale(self, lines: list[SaleLineRequest]) -> SalePreviewResult:
        products = {p.sku: p for p in self._repo.list_products()}
        batches = self._repo.list_batches()
        movements = self._repo.list_movements()
        allocations = self._plan_fefo_allocations(
            lines, products, batches, movements, self._today()
        )
        total_qty = quantize_qty(sum((a.qty for a in allocations), Decimal("0")))
        total_amount = quantize_price(
            sum((a.line_total for a in allocations), Decimal("0"))
        )
        return SalePreviewResult(
            allocations=allocations,
            total_qty=total_qty,
            total_amount=total_amount,
        )

    def record_sale(
        self, request: SaleRequest, *, user_email: str | None = None
    ) -> SaleResult:
        request_id = _validate_request_id(request.request_id)
        actor_email = (user_email or self._user_email).strip() or self._user_email
        prefix = _movement_prefix(request_id)
        with self._lock:
            products = {p.sku: p for p in self._repo.list_products()}
            batches = self._repo.list_batches()
            batch_map = {b.batch_id: b for b in batches}
            existing_movements = self._repo.list_movements()

            prior = [m for m in existing_movements if m.movement_id.startswith(prefix)]
            if prior:
                reconstructed: list[SaleAllocation] = []
                for mv in prior:
                    batch = batch_map.get(mv.batch_id)
                    sku = batch.sku if batch else ""
                    product = products.get(sku)
                    abs_qty = quantize_qty(abs(mv.qty))
                    line_idx = 0
                    match = re.search(r"::L(\d+)::S\d+$", mv.movement_id)
                    if match:
                        line_idx = int(match.group(1))
                    reconstructed.append(
                        SaleAllocation(
                            line_index=line_idx,
                            sku=sku,
                            product_name=product.name if product else sku,
                            batch_id=mv.batch_id,
                            batch_no=batch.batch_no if batch else mv.batch_id,
                            expiry_date=batch.expiry_date if batch else None,
                            qty=abs_qty,
                            unit_price=quantize_price(mv.unit_price),
                            line_total=quantize_price(abs_qty * mv.unit_price),
                        )
                    )
                total_qty = quantize_qty(
                    sum((a.qty for a in reconstructed), Decimal("0"))
                )
                total_amount = quantize_price(
                    sum((a.line_total for a in reconstructed), Decimal("0"))
                )
                return SaleResult(
                    request_id=request_id,
                    duplicate=True,
                    allocations=reconstructed,
                    movements=prior,
                    total_qty=total_qty,
                    total_amount=total_amount,
                )

            allocations = self._plan_fefo_allocations(
                request.lines, products, batches, existing_movements, self._today()
            )
            timestamp = self._now_iso()
            split_counters: dict[int, int] = defaultdict(int)
            new_movements: list[Movement] = []
            for alloc in allocations:
                split_idx = split_counters[alloc.line_index]
                split_counters[alloc.line_index] += 1
                new_movements.append(
                    Movement(
                        movement_id=_movement_id_for(
                            request_id, alloc.line_index, split_idx
                        ),
                        timestamp=timestamp,
                        batch_id=alloc.batch_id,
                        type="sale",
                        qty=-alloc.qty,
                        unit_price=alloc.unit_price,
                        user_email=actor_email,
                    )
                )

            self._repo.append_movements(new_movements)
            total_qty = quantize_qty(sum((a.qty for a in allocations), Decimal("0")))
            total_amount = quantize_price(
                sum((a.line_total for a in allocations), Decimal("0"))
            )
            return SaleResult(
                request_id=request_id,
                duplicate=False,
                allocations=allocations,
                movements=new_movements,
                total_qty=total_qty,
                total_amount=total_amount,
            )

    # -- Adjustments (reason shown in confirmation; no extra sheet columns) -

    def record_adjustment(
        self, request: AdjustmentRequest, *, user_email: str | None = None
    ) -> AdjustmentResult:
        request_id = _validate_request_id(request.request_id)
        actor_email = (user_email or self._user_email).strip() or self._user_email
        prefix = _movement_prefix(request_id)
        with self._lock:
            batches = {b.batch_id: b for b in self._repo.list_batches()}
            existing_movements = self._repo.list_movements()
            qty_map = compute_batch_quantities(existing_movements)

            prior = [m for m in existing_movements if m.movement_id.startswith(prefix)]
            if prior:
                mv = prior[0]
                current = qty_map.get(mv.batch_id, Decimal("0"))
                prev = quantize_qty(current - mv.qty)
                return AdjustmentResult(
                    request_id=request_id,
                    duplicate=True,
                    movement=mv,
                    previous_qty=prev,
                    new_qty=current,
                    reason=request.reason,
                    reason_persisted=False,
                )

            batch = batches.get(request.batch_id)
            if batch is None:
                raise NotFoundError(f"Batch {request.batch_id!r} not found")

            delta = quantize_qty(request.qty)
            if delta == 0:
                raise ValidationError("Adjustment qty must be non-zero")

            previous_qty = qty_map.get(batch.batch_id, Decimal("0"))
            new_qty = quantize_qty(previous_qty + delta)
            if new_qty < 0:
                raise ConflictError(
                    f"Adjustment would make batch {batch.batch_id!r} negative "
                    f"(current {decimal_to_str(previous_qty)}, delta {decimal_to_str(delta)})."
                )

            unit_price = quantize_price(
                request.unit_price if request.unit_price is not None else batch.cost_price
            )
            movement = Movement(
                movement_id=_movement_id_for(request_id, 0, 0),
                timestamp=self._now_iso(),
                batch_id=batch.batch_id,
                type="adjustment",
                qty=delta,
                unit_price=unit_price,
                user_email=actor_email,
            )
            self._repo.append_movements([movement])
            return AdjustmentResult(
                request_id=request_id,
                duplicate=False,
                movement=movement,
                previous_qty=previous_qty,
                new_qty=new_qty,
                reason=request.reason,
                reason_persisted=False,
            )

    # -- Movements & Reports ------------------------------------------------

    def list_movements(
        self,
        *,
        batch_id: str | None = None,
        sku: str | None = None,
        movement_type: MovementType | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
    ) -> list[dict[str, str]]:
        products = {p.sku: p for p in self._repo.list_products()}
        batches = {b.batch_id: b for b in self._repo.list_batches()}
        movements = self._repo.list_movements()

        rows: list[dict[str, str]] = []
        for mv in movements:
            batch = batches.get(mv.batch_id)
            product = products.get(batch.sku) if batch else None
            mv_date_str = mv.timestamp[:10]
            if batch_id and mv.batch_id != batch_id.strip():
                continue
            if sku and (batch is None or batch.sku.lower() != sku.strip().lower()):
                continue
            if movement_type and mv.type != movement_type:
                continue
            if date_from and mv_date_str < format_date(date_from):
                continue
            if date_to and mv_date_str > format_date(date_to):
                continue
            rows.append(
                {
                    "movement_id": mv.movement_id,
                    "timestamp": mv.timestamp,
                    "batch_id": mv.batch_id,
                    "sku": batch.sku if batch else "",
                    "product_name": product.name if product else "",
                    "batch_no": batch.batch_no if batch else "",
                    "type": mv.type,
                    "qty": decimal_to_str(quantize_qty(mv.qty)),
                    "unit_price": decimal_to_str(quantize_price(mv.unit_price)),
                    "user_email": mv.user_email,
                }
            )
        rows.sort(key=lambda r: (r["timestamp"], r["movement_id"]), reverse=True)
        return rows

    def get_report_rows(
        self,
        report_type: ReportType,
        *,
        category: str | None = None,
        search: str | None = None,
        sku: str | None = None,
        supplier_id: str | None = None,
        status: ExpiryStatus | None = None,
        movement_type: MovementType | None = None,
        date_from: date | None = None,
        date_to: date | None = None,
        include_zero: bool = False,
    ) -> list[dict[str, str]]:
        if report_type == "stock_summary":
            items = self.get_stock_summary(category=category, search=search)
            return [
                {
                    "sku": i.sku,
                    "name": i.name,
                    "category": i.category,
                    "unit": i.unit,
                    "pack_size": i.pack_size,
                    "hsn_code": i.hsn_code,
                    "gst_rate": decimal_to_str(i.gst_rate),
                    "selling_price": decimal_to_str(i.selling_price),
                    "reorder_level": decimal_to_str(i.reorder_level),
                    "total_qty": decimal_to_str(i.total_qty),
                    "sellable_qty": decimal_to_str(i.sellable_qty),
                    "expired_qty": decimal_to_str(i.expired_qty),
                    "expiring_soon_qty": decimal_to_str(i.expiring_soon_qty),
                    "batch_count": str(i.batch_count),
                    "low_stock": "yes" if i.low_stock else "no",
                }
                for i in items
            ]
        if report_type == "low_stock":
            items = [
                i
                for i in self.get_stock_summary(category=category, search=search)
                if i.low_stock
            ]
            return [
                {
                    "sku": i.sku,
                    "name": i.name,
                    "category": i.category,
                    "unit": i.unit,
                    "pack_size": i.pack_size,
                    "sellable_qty": decimal_to_str(i.sellable_qty),
                    "expired_qty": decimal_to_str(i.expired_qty),
                    "reorder_level": decimal_to_str(i.reorder_level),
                    "shortfall": decimal_to_str(
                        max(Decimal("0"), quantize_qty(i.reorder_level - i.sellable_qty))
                    ),
                }
                for i in items
            ]
        if report_type in ("batch_stock", "expiry"):
            items = self.get_batch_stock(
                sku=sku,
                category=category,
                supplier_id=supplier_id,
                status=status,
                include_zero=include_zero if report_type == "batch_stock" else False,
            )
            if report_type == "expiry" and status is None:
                items = [
                    b
                    for b in items
                    if b.expiry_status in ("expired", "expiring_soon")
                ]
            return [
                {
                    "batch_id": b.batch_id,
                    "sku": b.sku,
                    "product_name": b.product_name,
                    "category": b.category,
                    "batch_no": b.batch_no,
                    "supplier_name": b.supplier_name,
                    "mfg_date": format_date(b.mfg_date),
                    "expiry_date": format_date(b.expiry_date),
                    "current_qty": decimal_to_str(b.current_qty),
                    "unit": b.unit,
                    "cost_price": decimal_to_str(b.cost_price),
                    "selling_price": decimal_to_str(b.selling_price),
                    "days_to_expiry": (
                        "" if b.days_to_expiry is None else str(b.days_to_expiry)
                    ),
                    "expiry_status": b.expiry_status,
                }
                for b in items
            ]
        if report_type == "movements":
            return self.list_movements(
                sku=sku,
                movement_type=movement_type,
                date_from=date_from,
                date_to=date_to,
            )
        raise ValidationError(f"Unsupported report type: {report_type!r}")

    def export_report_csv(
        self,
        report_type: ReportType,
        **filters,
    ) -> tuple[str, str]:
        rows = self.get_report_rows(report_type, **filters)
        buf = io.StringIO()
        default_headers: dict[ReportType, list[str]] = {
            "stock_summary": [
                "sku",
                "name",
                "category",
                "unit",
                "pack_size",
                "hsn_code",
                "gst_rate",
                "selling_price",
                "reorder_level",
                "total_qty",
                "sellable_qty",
                "expired_qty",
                "expiring_soon_qty",
                "batch_count",
                "low_stock",
            ],
            "low_stock": [
                "sku",
                "name",
                "category",
                "unit",
                "pack_size",
                "sellable_qty",
                "expired_qty",
                "reorder_level",
                "shortfall",
            ],
            "batch_stock": [
                "batch_id",
                "sku",
                "product_name",
                "category",
                "batch_no",
                "supplier_name",
                "mfg_date",
                "expiry_date",
                "current_qty",
                "unit",
                "cost_price",
                "selling_price",
                "days_to_expiry",
                "expiry_status",
            ],
            "expiry": [
                "batch_id",
                "sku",
                "product_name",
                "category",
                "batch_no",
                "supplier_name",
                "mfg_date",
                "expiry_date",
                "current_qty",
                "unit",
                "cost_price",
                "selling_price",
                "days_to_expiry",
                "expiry_status",
            ],
            "movements": [
                "movement_id",
                "timestamp",
                "batch_id",
                "sku",
                "product_name",
                "batch_no",
                "type",
                "qty",
                "unit_price",
                "user_email",
            ],
        }
        headers = list(rows[0].keys()) if rows else default_headers[report_type]
        writer = csv.DictWriter(buf, fieldnames=headers)
        writer.writeheader()
        writer.writerows(rows)
        filename = f"{report_type}_{format_date(self._today())}.csv"
        return filename, buf.getvalue()
