"""FastAPI application exposing thin REST routes over InventoryService."""

from __future__ import annotations

from datetime import date

from fastapi import Cookie, Depends, FastAPI, HTTPException, Query, Response
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .auth import PasswordStore, SESSION_COOKIE_NAME, SessionManager
from .config import IST, Settings, today_ist
from .models import (
    AdjustmentRequest,
    AdjustmentResult,
    AuthSessionResponse,
    BatchStockView,
    ChangePasswordRequest,
    DashboardSummary,
    ExpiryStatus,
    ExportPreviewRequest,
    ExportPreviewResult,
    ExportRequest,
    ExportResult,
    HealthResponse,
    LoginRequest,
    MovementType,
    Product,
    ProductStockSummary,
    ProductUpdate,
    PurchaseRequest,
    PurchaseResult,
    ReportType,
    ResetPasswordRequest,
    SalePreviewRequest,
    SalePreviewResult,
    SaleRequest,
    SaleResult,
    Supplier,
    SupplierCreate,
    SupplierUpdate,
    User,
    UserCreateRequest,
    UserUpdateRequest,
)
from .repository import (
    ExcelRepository,
    GoogleSheetsRepository,
    RateLimitError,
    RepositoryError,
)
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
    password_store: PasswordStore | None = None,
) -> FastAPI:
    app_settings = settings or Settings.from_env()
    if service is None:
        if app_settings.storage_backend == "excel":
            repo = ExcelRepository(app_settings.resolve_excel_file())
        else:
            repo = GoogleSheetsRepository(app_settings)
        app_service = InventoryService(
            repo, user_email=app_settings.default_user_email
        )
    else:
        app_service = service

    pw_store = password_store or PasswordStore(app_settings.resolve_auth_file())
    sessions = SessionManager(
        secret=app_settings.auth_secret,
        ttl_hours=app_settings.session_ttl_hours,
    )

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
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "OPTIONS"],
        allow_headers=["*"],
    )

    def get_service() -> InventoryService:
        return app_service

    def require_user(
        session_token: str | None = Cookie(default=None, alias=SESSION_COOKIE_NAME),
    ) -> AuthSessionResponse:
        if not app_settings.auth_enabled:
            return AuthSessionResponse(
                email=app_settings.default_user_email,
                name="Local Operator",
                role="admin",
                auth_enabled=False,
            )
        claims = sessions.verify_token(session_token)
        if claims is None:
            raise HTTPException(status_code=401, detail="Please sign in to continue.")
        # Re-check user is still active in Users tab so disabling a user takes effect immediately.
        active_user = app_service.find_active_user(claims["email"])
        if active_user is None:
            raise HTTPException(status_code=401, detail="Account is inactive or removed.")
        return AuthSessionResponse(
            email=active_user.email,
            name=active_user.name,
            role=active_user.role,
            auth_enabled=True,
        )

    def require_operator(
        current_user: AuthSessionResponse = Depends(require_user),
    ) -> AuthSessionResponse:
        if current_user.role not in ("admin", "staff"):
            raise HTTPException(
                status_code=403,
                detail="Your account is read-only (viewer). Ask an admin for access.",
            )
        return current_user

    def require_admin(
        current_user: AuthSessionResponse = Depends(require_user),
    ) -> AuthSessionResponse:
        if current_user.role != "admin":
            raise HTTPException(
                status_code=403,
                detail="Admin role is required for this action.",
            )
        return current_user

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
            storage_backend=app_settings.storage_backend,
            detail=detail,
        )

    # -- Auth routes --------------------------------------------------------

    @app.get("/api/auth/me", response_model=AuthSessionResponse)
    def auth_me(
        current_user: AuthSessionResponse = Depends(require_user),
    ) -> AuthSessionResponse:
        return current_user

    @app.post("/api/auth/login", response_model=AuthSessionResponse)
    def auth_login(
        payload: LoginRequest,
        response: Response,
        svc: InventoryService = Depends(get_service),
    ) -> AuthSessionResponse:
        user = svc.find_active_user(payload.username)
        if user is None or not pw_store.verify(user.email, payload.password):
            raise HTTPException(
                status_code=401, detail="Invalid username/email or password."
            )
        token = sessions.create_token(user)
        response.set_cookie(
            key=SESSION_COOKIE_NAME,
            value=token,
            httponly=True,
            samesite="lax",
            secure=False,
            max_age=app_settings.session_ttl_hours * 3600,
            path="/",
        )
        return AuthSessionResponse(
            email=user.email,
            name=user.name,
            role=user.role,
            auth_enabled=app_settings.auth_enabled,
        )

    @app.post("/api/auth/logout")
    def auth_logout(response: Response) -> dict[str, bool]:
        response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
        return {"ok": True}

    @app.post("/api/auth/change-password")
    def auth_change_password(
        payload: ChangePasswordRequest,
        current_user: AuthSessionResponse = Depends(require_user),
    ) -> dict[str, bool]:
        if not pw_store.verify(current_user.email, payload.current_password):
            raise HTTPException(status_code=400, detail="Current password is incorrect.")
        pw_store.set_password(current_user.email, payload.new_password, overwrite=True)
        return {"ok": True}

    # -- User management (admin only) ---------------------------------------

    @app.get("/api/users", response_model=list[User])
    def list_users(
        _: AuthSessionResponse = Depends(require_admin),
        svc: InventoryService = Depends(get_service),
    ) -> list[User]:
        return svc.list_users()

    @app.post("/api/users", response_model=User, status_code=201)
    def create_user(
        payload: UserCreateRequest,
        _: AuthSessionResponse = Depends(require_admin),
        svc: InventoryService = Depends(get_service),
    ) -> User:
        new_user = User(
            email=payload.email,
            name=payload.name,
            role=payload.role,
            active=payload.active,
        )
        created = svc.create_user(new_user)
        pw_store.set_password(created.email, payload.password, overwrite=True)
        return created

    @app.put("/api/users/{email}", response_model=User)
    def update_user(
        email: str,
        payload: UserUpdateRequest,
        current_user: AuthSessionResponse = Depends(require_admin),
        svc: InventoryService = Depends(get_service),
    ) -> User:
        return svc.update_user(email, payload, acting_email=current_user.email)

    @app.post("/api/users/{email}/reset-password")
    def reset_user_password(
        email: str,
        payload: ResetPasswordRequest,
        _: AuthSessionResponse = Depends(require_admin),
        svc: InventoryService = Depends(get_service),
    ) -> dict[str, bool]:
        target = email.strip().lower()
        if not any(u.email.lower() == target for u in svc.list_users()):
            raise NotFoundError(f"User {target!r} not found")
        pw_store.set_password(target, payload.new_password, overwrite=True)
        return {"ok": True}

    @app.get("/api/dashboard", response_model=DashboardSummary)
    def dashboard(
        _: AuthSessionResponse = Depends(require_user),
        svc: InventoryService = Depends(get_service),
    ) -> DashboardSummary:
        return svc.get_dashboard()

    # Products
    @app.get("/api/products", response_model=list[Product])
    def list_products(
        category: str | None = Query(default=None),
        search: str | None = Query(default=None),
        _: AuthSessionResponse = Depends(require_user),
        svc: InventoryService = Depends(get_service),
    ) -> list[Product]:
        return svc.list_products(category=category, search=search)

    @app.post("/api/products", response_model=Product, status_code=201)
    def create_product(
        payload: Product,
        _: AuthSessionResponse = Depends(require_admin),
        svc: InventoryService = Depends(get_service),
    ) -> Product:
        return svc.create_product(payload)

    @app.put("/api/products/{sku}", response_model=Product)
    def update_product(
        sku: str,
        payload: ProductUpdate,
        _: AuthSessionResponse = Depends(require_admin),
        svc: InventoryService = Depends(get_service),
    ) -> Product:
        return svc.update_product(sku, payload)

    # Suppliers
    @app.get("/api/suppliers", response_model=list[Supplier])
    def list_suppliers(
        search: str | None = Query(default=None),
        _: AuthSessionResponse = Depends(require_user),
        svc: InventoryService = Depends(get_service),
    ) -> list[Supplier]:
        return svc.list_suppliers(search=search)

    @app.post("/api/suppliers", response_model=Supplier, status_code=201)
    def create_supplier(
        payload: SupplierCreate,
        _: AuthSessionResponse = Depends(require_admin),
        svc: InventoryService = Depends(get_service),
    ) -> Supplier:
        return svc.create_supplier(payload)

    @app.put("/api/suppliers/{supplier_id}", response_model=Supplier)
    def update_supplier(
        supplier_id: str,
        payload: SupplierUpdate,
        _: AuthSessionResponse = Depends(require_admin),
        svc: InventoryService = Depends(get_service),
    ) -> Supplier:
        return svc.update_supplier(supplier_id, payload)

    # Stock views
    @app.get("/api/stock", response_model=list[ProductStockSummary])
    def stock_summary(
        category: str | None = Query(default=None),
        search: str | None = Query(default=None),
        _: AuthSessionResponse = Depends(require_user),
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
        _: AuthSessionResponse = Depends(require_user),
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
        payload: PurchaseRequest,
        current_user: AuthSessionResponse = Depends(require_operator),
        svc: InventoryService = Depends(get_service),
    ) -> PurchaseResult:
        return svc.record_purchase(payload, user_email=current_user.email)

    # Sales
    @app.post("/api/sales/preview", response_model=SalePreviewResult)
    def preview_sale(
        payload: SalePreviewRequest,
        _: AuthSessionResponse = Depends(require_user),
        svc: InventoryService = Depends(get_service),
    ) -> SalePreviewResult:
        return svc.preview_sale(payload.lines)

    @app.post("/api/sales", response_model=SaleResult, status_code=201)
    def create_sale(
        payload: SaleRequest,
        current_user: AuthSessionResponse = Depends(require_operator),
        svc: InventoryService = Depends(get_service),
    ) -> SaleResult:
        return svc.record_sale(payload, user_email=current_user.email)

    # Export Products (FEFO outbound shipments in USD)
    @app.get("/api/exports", response_model=list[dict[str, str]])
    def list_exports(
        search: str | None = Query(default=None),
        country: str | None = Query(default=None),
        sku: str | None = Query(default=None),
        _: AuthSessionResponse = Depends(require_user),
        svc: InventoryService = Depends(get_service),
    ) -> list[dict[str, str]]:
        return svc.list_exports(search=search, country=country, sku=sku)

    @app.post("/api/exports/preview", response_model=ExportPreviewResult)
    def preview_export(
        payload: ExportPreviewRequest,
        _: AuthSessionResponse = Depends(require_user),
        svc: InventoryService = Depends(get_service),
    ) -> ExportPreviewResult:
        return svc.preview_export(payload.lines, payload.fx_rate_inr_per_usd)

    @app.post("/api/exports", response_model=ExportResult, status_code=201)
    def create_export(
        payload: ExportRequest,
        current_user: AuthSessionResponse = Depends(require_operator),
        svc: InventoryService = Depends(get_service),
    ) -> ExportResult:
        return svc.record_export(payload, user_email=current_user.email)

    # Adjustments
    @app.post("/api/adjustments", response_model=AdjustmentResult, status_code=201)
    def create_adjustment(
        payload: AdjustmentRequest,
        current_user: AuthSessionResponse = Depends(require_operator),
        svc: InventoryService = Depends(get_service),
    ) -> AdjustmentResult:
        return svc.record_adjustment(payload, user_email=current_user.email)

    # Movements ledger
    @app.get("/api/movements", response_model=list[dict[str, str]])
    def list_movements(
        batch_id: str | None = Query(default=None),
        sku: str | None = Query(default=None),
        type: MovementType | None = Query(default=None),
        date_from: date | None = Query(default=None),
        date_to: date | None = Query(default=None),
        _: AuthSessionResponse = Depends(require_user),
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
        _: AuthSessionResponse = Depends(require_user),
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
        _: AuthSessionResponse = Depends(require_user),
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
