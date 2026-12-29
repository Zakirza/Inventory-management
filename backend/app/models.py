"""Pydantic models for sheets, business operations, and API payloads."""

from __future__ import annotations

import re
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

MovementType = Literal["purchase", "sale", "adjustment"]
ProductCategory = Literal["spices", "herbs", "pulses", "grains", "oils", "other"]
ExpiryStatus = Literal["ok", "expiring_soon", "expired", "no_expiry"]
ReportType = Literal[
    "stock_summary",
    "batch_stock",
    "movements",
    "low_stock",
    "expiry",
    "suppliers",
    "exports",
]
UserRole = Literal["admin", "staff", "viewer"]

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
QTY_QUANT = Decimal("0.001")
PRICE_QUANT = Decimal("0.01")


def quantize_qty(value: Decimal) -> Decimal:
    return value.quantize(QTY_QUANT, rounding=ROUND_HALF_UP)


def quantize_price(value: Decimal) -> Decimal:
    return value.quantize(PRICE_QUANT, rounding=ROUND_HALF_UP)


def decimal_to_str(value: Decimal) -> str:
    """Format Decimal cleanly for JSON/CSV/Sheets RAW without trailing zeros or scientific notation."""
    normalized = value.normalize()
    text = format(normalized, "f")
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    return text if text and text != "-0" else "0"


def _parse_iso_date(value: str | date | None, field_name: str) -> date | None:
    if value is None:
        return None
    if isinstance(value, date):
        return value
    text = value.strip()
    if not text:
        return None
    if not DATE_RE.match(text):
        raise ValueError(f"{field_name} must be in YYYY-MM-DD format")
    return date.fromisoformat(text)


# ---------------------------------------------------------------------------
# Sheet domain entities (exact column alignment with Google Spreadsheet tabs)
# ---------------------------------------------------------------------------


class Product(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    sku: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    category: ProductCategory
    unit: str = Field(..., min_length=1, max_length=32)
    pack_size: str = Field(..., min_length=1, max_length=64)
    hsn_code: str = Field(default="", max_length=32)
    gst_rate: Decimal = Field(default=Decimal("0"), ge=0, le=100)
    selling_price: Decimal = Field(..., ge=0)
    reorder_level: Decimal = Field(default=Decimal("0"), ge=0)

    @field_validator("category", mode="before")
    @classmethod
    def _normalize_category(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip().lower()
        return v


class ProductUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(..., min_length=1, max_length=200)
    category: ProductCategory
    unit: str = Field(..., min_length=1, max_length=32)
    pack_size: str = Field(..., min_length=1, max_length=64)
    hsn_code: str = Field(default="", max_length=32)
    gst_rate: Decimal = Field(default=Decimal("0"), ge=0, le=100)
    selling_price: Decimal = Field(..., ge=0)
    reorder_level: Decimal = Field(default=Decimal("0"), ge=0)

    @field_validator("category", mode="before")
    @classmethod
    def _normalize_category(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip().lower()
        return v


class Supplier(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    supplier_id: str = Field(..., min_length=1, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    phone: str = Field(default="", max_length=32)
    gstin: str = Field(default="", max_length=32)
    licence_no: str = Field(default="", max_length=64)


class SupplierCreate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    supplier_id: str | None = Field(default=None, max_length=64)
    name: str = Field(..., min_length=1, max_length=200)
    phone: str = Field(default="", max_length=32)
    gstin: str = Field(default="", max_length=32)
    licence_no: str = Field(default="", max_length=64)


class SupplierUpdate(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str = Field(..., min_length=1, max_length=200)
    phone: str = Field(default="", max_length=32)
    gstin: str = Field(default="", max_length=32)
    licence_no: str = Field(default="", max_length=64)


class Batch(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    batch_id: str = Field(..., min_length=1, max_length=128)
    sku: str = Field(..., min_length=1, max_length=64)
    batch_no: str = Field(..., min_length=1, max_length=64)
    mfg_date: date | None = None
    expiry_date: date | None = None
    supplier_id: str = Field(..., min_length=1, max_length=64)
    cost_price: Decimal = Field(..., ge=0)

    @field_validator("mfg_date", "expiry_date", mode="before")
    @classmethod
    def _validate_dates(cls, v: object, info) -> date | None:
        return _parse_iso_date(v, info.field_name)  # type: ignore[arg-type]


class Movement(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    movement_id: str = Field(..., min_length=1, max_length=160)
    timestamp: str = Field(..., min_length=1, max_length=64)
    batch_id: str = Field(..., min_length=1, max_length=128)
    type: MovementType
    qty: Decimal
    unit_price: Decimal = Field(..., ge=0)
    user_email: str = Field(..., min_length=1, max_length=200)


class ExportRecord(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    export_id: str = Field(..., min_length=1, max_length=160)
    timestamp: str = Field(..., min_length=1, max_length=64)
    shipment_no: str = Field(..., min_length=1, max_length=80)
    ship_to_country: str = Field(..., min_length=1, max_length=100)
    customer_name: str = Field(..., min_length=1, max_length=160)
    batch_id: str = Field(..., min_length=1, max_length=128)
    sku: str = Field(..., min_length=1, max_length=64)
    batch_no: str = Field(..., min_length=1, max_length=64)
    qty: Decimal = Field(..., gt=0)
    amount_usd: Decimal = Field(..., ge=0)
    fx_rate_inr_per_usd: Decimal = Field(..., gt=0)
    user_email: str = Field(..., min_length=1, max_length=200)


class ExportLineRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    sku: str = Field(..., min_length=1, max_length=64)
    qty: Decimal = Field(..., gt=0)
    unit_price_usd: Decimal | None = Field(default=None, ge=0)


class ExportPreviewRequest(BaseModel):
    fx_rate_inr_per_usd: Decimal = Field(default=Decimal("84"), gt=0)
    lines: list[ExportLineRequest] = Field(..., min_length=1)


class ExportRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    request_id: str = Field(..., min_length=1, max_length=80)
    shipment_no: str = Field(..., min_length=1, max_length=80)
    ship_to_country: str = Field(..., min_length=1, max_length=100)
    customer_name: str = Field(..., min_length=1, max_length=160)
    fx_rate_inr_per_usd: Decimal = Field(default=Decimal("84"), gt=0)
    lines: list[ExportLineRequest] = Field(..., min_length=1)


class ExportBatchAllocation(BaseModel):
    line_index: int
    sku: str
    product_name: str
    batch_id: str
    batch_no: str
    expiry_date: date | None
    qty: Decimal
    unit_price_usd: Decimal
    amount_usd: Decimal


class ExportPreviewResult(BaseModel):
    fx_rate_inr_per_usd: Decimal
    allocations: list[ExportBatchAllocation]
    total_qty: Decimal
    total_amount_usd: Decimal


class ExportResult(BaseModel):
    request_id: str
    shipment_no: str
    ship_to_country: str
    customer_name: str
    fx_rate_inr_per_usd: Decimal
    duplicate: bool = False
    recovered: bool = False
    allocations: list[ExportBatchAllocation]
    exports: list[ExportRecord]
    movements: list[Movement]
    total_qty: Decimal
    total_amount_usd: Decimal


class User(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    email: str = Field(..., min_length=1, max_length=200)
    name: str = Field(..., min_length=1, max_length=120)
    role: UserRole = "staff"
    active: bool = True

    @field_validator("email", mode="before")
    @classmethod
    def _normalize_email(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip().lower()
        return v

    @field_validator("role", mode="before")
    @classmethod
    def _normalize_role(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip().lower()
        return v


class LoginRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    username: str = Field(..., min_length=1, max_length=200)
    password: str = Field(..., min_length=1, max_length=200)


class AuthSessionResponse(BaseModel):
    email: str
    name: str
    role: UserRole
    auth_enabled: bool = True


class UserCreateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    email: str = Field(..., min_length=3, max_length=200)
    name: str = Field(..., min_length=1, max_length=120)
    role: UserRole = "staff"
    active: bool = True
    password: str = Field(..., min_length=4, max_length=200)

    @field_validator("email", mode="before")
    @classmethod
    def _normalize_email(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip().lower()
        return v

    @field_validator("role", mode="before")
    @classmethod
    def _normalize_role(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip().lower()
        return v


class UserUpdateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    name: str | None = Field(default=None, min_length=1, max_length=120)
    role: UserRole | None = None
    active: bool | None = None

    @field_validator("role", mode="before")
    @classmethod
    def _normalize_role(cls, v: object) -> object:
        if isinstance(v, str):
            return v.strip().lower()
        return v


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(..., min_length=1, max_length=200)
    new_password: str = Field(..., min_length=4, max_length=200)


class ResetPasswordRequest(BaseModel):
    new_password: str = Field(..., min_length=4, max_length=200)


# ---------------------------------------------------------------------------
# Operation requests & responses
# ---------------------------------------------------------------------------


class PurchaseLineRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    sku: str = Field(..., min_length=1, max_length=64)
    batch_no: str = Field(..., min_length=1, max_length=64)
    mfg_date: date | None = None
    expiry_date: date | None = None
    cost_price: Decimal = Field(..., ge=0)
    qty: Decimal = Field(..., gt=0)

    @field_validator("mfg_date", "expiry_date", mode="before")
    @classmethod
    def _validate_dates(cls, v: object, info) -> date | None:
        return _parse_iso_date(v, info.field_name)  # type: ignore[arg-type]

    @model_validator(mode="after")
    def _check_date_order(self) -> PurchaseLineRequest:
        if self.mfg_date and self.expiry_date and self.expiry_date < self.mfg_date:
            raise ValueError("expiry_date cannot be earlier than mfg_date")
        return self


class PurchaseRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    request_id: str = Field(..., min_length=1, max_length=80)
    supplier_id: str = Field(..., min_length=1, max_length=64)
    lines: list[PurchaseLineRequest] = Field(..., min_length=1)


class PurchaseResult(BaseModel):
    request_id: str
    duplicate: bool = False
    recovered: bool = False
    batches: list[Batch]
    movements: list[Movement]


class SaleLineRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    sku: str = Field(..., min_length=1, max_length=64)
    qty: Decimal = Field(..., gt=0)
    unit_price: Decimal | None = Field(default=None, ge=0)


class SalePreviewRequest(BaseModel):
    lines: list[SaleLineRequest] = Field(..., min_length=1)


class SaleRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    request_id: str = Field(..., min_length=1, max_length=80)
    lines: list[SaleLineRequest] = Field(..., min_length=1)


class SaleAllocation(BaseModel):
    line_index: int
    sku: str
    product_name: str
    batch_id: str
    batch_no: str
    expiry_date: date | None
    qty: Decimal
    unit_price: Decimal
    line_total: Decimal


class SalePreviewResult(BaseModel):
    allocations: list[SaleAllocation]
    total_qty: Decimal
    total_amount: Decimal


class SaleResult(BaseModel):
    request_id: str
    duplicate: bool = False
    allocations: list[SaleAllocation]
    movements: list[Movement]
    total_qty: Decimal
    total_amount: Decimal


class AdjustmentRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    request_id: str = Field(..., min_length=1, max_length=80)
    batch_id: str = Field(..., min_length=1, max_length=128)
    qty: Decimal
    unit_price: Decimal | None = Field(default=None, ge=0)
    reason: str = Field(..., min_length=1, max_length=300)

    @field_validator("qty")
    @classmethod
    def _non_zero(cls, v: Decimal) -> Decimal:
        if v == 0:
            raise ValueError("Adjustment qty must be non-zero")
        return v


class AdjustmentResult(BaseModel):
    request_id: str
    duplicate: bool = False
    movement: Movement
    previous_qty: Decimal
    new_qty: Decimal
    reason: str
    reason_persisted: bool = False


# ---------------------------------------------------------------------------
# View models (stock, dashboard, reports)
# ---------------------------------------------------------------------------


class BatchStockView(BaseModel):
    batch_id: str
    sku: str
    product_name: str
    category: ProductCategory
    unit: str
    pack_size: str
    batch_no: str
    supplier_id: str
    supplier_name: str
    mfg_date: date | None
    expiry_date: date | None
    cost_price: Decimal
    selling_price: Decimal
    current_qty: Decimal
    days_to_expiry: int | None
    expiry_status: ExpiryStatus


class ProductStockSummary(BaseModel):
    sku: str
    name: str
    category: ProductCategory
    unit: str
    pack_size: str
    hsn_code: str
    gst_rate: Decimal
    selling_price: Decimal
    reorder_level: Decimal
    total_qty: Decimal
    sellable_qty: Decimal
    expired_qty: Decimal
    expiring_soon_qty: Decimal
    batch_count: int
    low_stock: bool


class DashboardSummary(BaseModel):
    as_of_date: date
    total_products: int
    total_suppliers: int
    low_stock_count: int
    expired_batch_count: int
    expiring_soon_count: int
    low_stock_items: list[ProductStockSummary]
    expired_batches: list[BatchStockView]
    expiring_soon_batches: list[BatchStockView]


class HealthResponse(BaseModel):
    status: str
    timezone: str
    today_ist: date
    sheets_connected: bool
    storage_backend: str = "excel"
    detail: str | None = None
