"""FastAPI application exposing thin REST routes over InventoryService."""

from __future__ import annotations

from datetime import date

from fastapi import Depends, FastAPI, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import IST, Settings, today_ist
from .models import (
    AdjustmentRequest,
    AdjustmentResult,
    BatchStockView,
    DashboardSummary,
    ExpiryStatus,
    HealthResponse,
    MovementType,
    Product,
    ProductStockSummary,
    ProductUpdate,
    PurchaseRequest,
    PurchaseResult,
    ReportType,
    SalePreviewRequest,
    SalePreviewResult,
    SaleRequest,
    SaleResult,
    Supplier,
    SupplierCreate,
    SupplierUpdate,
)
from .repository import GoogleSheetsRepository, RateLimitError, RepositoryError
from .service import (
    ConflictError,
    InventoryService,
    NotFoundError,
    PartialWriteError,
    ValidationError,
)


def create_app(
    *,
    service: InventoryService | None = None,
    settings: Settings | None = None,
) -> FastAPI:
    app_settings = settings or Settings.from_env()
    if service is None:
        repo = GoogleSheetsRepository(app_settings)
        app_service = InventoryService(
            repo, user_email=app_settings.default_user_email
        )
    else:
        app_service = service

    app = FastAPI(
        title="Agri-Input Inventory Management API",
        version="1.0.0",
        description=(
            "Backend API for an Indian agri-input dealer (seeds, fertilisers, pesticides). "
            "Run with a single worker process so the in-process stock lock stays authoritative."
        ),
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=list(app_settings.cors_origins),
        allow_credentials=False,
        allow_methods=["GET", "POST", "PUT", "OPTIONS"],
        allow_headers=["*"],
    )

    def get_service() -> InventoryService:
        return app_service

    # -- Domain exception handlers ------------------------------------------

    @app.exception_handler(ValidationError)
    async def _validation_error_handler(_, exc: ValidationError) -> JSONResponse:
        return JSONResponse(status_code=400, content={"detail": str(exc)})

    @app.exception_handler(NotFoundError)
    async def _not_found_handler(_, exc: NotFoundError) -> JSONResponse:
        return JSONResponse(status_code=404, content={"detail": str(exc)})

    @app.exception_handler(ConflictError)
    async def _conflict_handler(_, exc: ConflictError) -> JSONResponse:
        return JSONResponse(status_code=409, content={"detail": str(exc)})

    @app.exception_handler(PartialWriteError)
    async def _partial_write_handler(_, exc: PartialWriteError) -> JSONResponse:
        return JSONResponse(
            status_code=502,
            content={
                "detail": str(exc),
                "request_id": exc.request_id,
                "retryable_with_same_request_id": True,
            },
        )

    @app.exception_handler(RateLimitError)
    async def _rate_limit_handler(_, exc: RateLimitError) -> JSONResponse:
        return JSONResponse(status_code=429, content={"detail": str(exc)})

    @app.exception_handler(RepositoryError)
    async def _repo_error_handler(_, exc: RepositoryError) -> JSONResponse:
        return JSONResponse(status_code=503, content={"detail": str(exc)})

    # -- Routes -------------------------------------------------------------

    @app.get("/api/health", response_model=HealthResponse)
    def health(svc: InventoryService = Depends(get_service)) -> HealthResponse:
        connected, detail = svc.health_check()
        return HealthResponse(
            status="ok" if connected else "degraded",
            timezone=str(IST),
            today_ist=today_ist(),
            sheets_connected=connected,
            detail=detail,
        )

    @app.get("/api/dashboard", response_model=DashboardSummary)
    def dashboard(svc: InventoryService = Depends(get_service)) -> DashboardSummary:
        return svc.get_dashboard()

    # Products
    @app.get("/api/products", response_model=list[Product])
    def list_products(
        category: str | None = Query(default=None),
        search: str | None = Query(default=None),
        svc: InventoryService = Depends(get_service),
    ) -> list[Product]:
        return svc.list_products(category=category, search=search)

    @app.post("/api/products", response_model=Product, status_code=201)
    def create_product(
        payload: Product, svc: InventoryService = Depends(get_service)
    ) -> Product:
        return svc.create_product(payload)

    @app.put("/api/products/{sku}", response_model=Product)
    def update_product(
        sku: str,
        payload: ProductUpdate,
        svc: InventoryService = Depends(get_service),
    ) -> Product:
        return svc.update_product(sku, payload)

    # Suppliers
    @app.get("/api/suppliers", response_model=list[Supplier])
    def list_suppliers(
        search: str | None = Query(default=None),
        svc: InventoryService = Depends(get_service),
    ) -> list[Supplier]:
        return svc.list_suppliers(search=search)

    @app.post("/api/suppliers", response_model=Supplier, status_code=201)
    def create_supplier(
        payload: SupplierCreate, svc: InventoryService = Depends(get_service)
    ) -> Supplier:
        return svc.create_supplier(payload)

    @app.put("/api/suppliers/{supplier_id}", response_model=Supplier)
    def update_supplier(
        supplier_id: str,
        payload: SupplierUpdate,
        svc: InventoryService = Depends(get_service),
    ) -> Supplier:
        return svc.update_supplier(supplier_id, payload)

    # Stock views
    @app.get("/api/stock", response_model=list[ProductStockSummary])
    def stock_summary(
        category: str | None = Query(default=None),
        search: str | None = Query(default=None),
        svc: InventoryService = Depends(get_service),
    ) -> list[ProductStockSummary]:
        return svc.get_stock_summary(category=category, search=search)

    @app.get("/api/stock/batches", response_model=list[BatchStockView])
    def stock_by_batch(
        sku: str | None = Query(default=None),
        category: str | None = Query(default=None),
        supplier_id: str | None = Query(default=None),
        status: ExpiryStatus | None = Query(default=None),
        include_zero: bool = Query(default=False),
        svc: InventoryService = Depends(get_service),
    ) -> list[BatchStockView]:
        return svc.get_batch_stock(
            sku=sku,
            category=category,
            supplier_id=supplier_id,
            status=status,
            include_zero=include_zero,
        )

    # Purchases
    @app.post("/api/purchases", response_model=PurchaseResult, status_code=201)
    def create_purchase(
        payload: PurchaseRequest, svc: InventoryService = Depends(get_service)
    ) -> PurchaseResult:
        return svc.record_purchase(payload)

    # Sales
    @app.post("/api/sales/preview", response_model=SalePreviewResult)
    def preview_sale(
        payload: SalePreviewRequest, svc: InventoryService = Depends(get_service)
    ) -> SalePreviewResult:
        return svc.preview_sale(payload.lines)

    @app.post("/api/sales", response_model=SaleResult, status_code=201)
    def create_sale(
        payload: SaleRequest, svc: InventoryService = Depends(get_service)
    ) -> SaleResult:
        return svc.record_sale(payload)

    # Adjustments
    @app.post("/api/adjustments", response_model=AdjustmentResult, status_code=201)
    def create_adjustment(
        payload: AdjustmentRequest, svc: InventoryService = Depends(get_service)
    ) -> AdjustmentResult:
        return svc.record_adjustment(payload)

    # Movements ledger
    @app.get("/api/movements", response_model=list[dict[str, str]])
    def list_movements(
        batch_id: str | None = Query(default=None),
        sku: str | None = Query(default=None),
        type: MovementType | None = Query(default=None),
        date_from: date | None = Query(default=None),
        date_to: date | None = Query(default=None),
        svc: InventoryService = Depends(get_service),
    ) -> list[dict[str, str]]:
        return svc.list_movements(
            batch_id=batch_id,
            sku=sku,
            movement_type=type,
            date_from=date_from,
            date_to=date_to,
        )

    # Reports & CSV export
    @app.get("/api/reports/{report_type}", response_model=list[dict[str, str]])
    def get_report(
        report_type: ReportType,
        category: str | None = Query(default=None),
        search: str | None = Query(default=None),
        sku: str | None = Query(default=None),
        supplier_id: str | None = Query(default=None),
        status: ExpiryStatus | None = Query(default=None),
        type: MovementType | None = Query(default=None),
        date_from: date | None = Query(default=None),
        date_to: date | None = Query(default=None),
        include_zero: bool = Query(default=False),
        svc: InventoryService = Depends(get_service),
    ) -> list[dict[str, str]]:
        return svc.get_report_rows(
            report_type,
            category=category,
            search=search,
            sku=sku,
            supplier_id=supplier_id,
            status=status,
            movement_type=type,
            date_from=date_from,
            date_to=date_to,
            include_zero=include_zero,
        )

    @app.get("/api/reports/{report_type}/csv")
    def export_report_csv(
        report_type: ReportType,
        category: str | None = Query(default=None),
        search: str | None = Query(default=None),
        sku: str | None = Query(default=None),
        supplier_id: str | None = Query(default=None),
        status: ExpiryStatus | None = Query(default=None),
        type: MovementType | None = Query(default=None),
        date_from: date | None = Query(default=None),
        date_to: date | None = Query(default=None),
        include_zero: bool = Query(default=False),
        svc: InventoryService = Depends(get_service),
    ) -> Response:
        filename, csv_content = svc.export_report_csv(
            report_type,
            category=category,
            search=search,
            sku=sku,
            supplier_id=supplier_id,
            status=status,
            movement_type=type,
            date_from=date_from,
            date_to=date_to,
            include_zero=include_zero,
        )
        return Response(
            content=csv_content,
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": f'attachment; filename="{filename}"'},
        )

    return app


app = create_app()
