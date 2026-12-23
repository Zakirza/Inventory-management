"""Unit and API tests for Export Products (FEFO batches, shipment, USD, recovery)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.auth import PasswordStore
from app.config import Settings
from app.main import create_app
from app.models import (
    ExportLineRequest,
    ExportRequest,
    Product,
    PurchaseLineRequest,
    PurchaseRequest,
    SupplierCreate,
    User,
)
from app.service import ConflictError, InventoryService, PartialWriteError
from tests.fake_repository import FakeRepository

TODAY = date(2026, 12, 23)


def make_export_service() -> tuple[FakeRepository, InventoryService]:
    repo = FakeRepository()
    svc = InventoryService(
        repo,
        user_email="dealer@local",
        today_provider=lambda: TODAY,
        now_provider=lambda: "2026-12-23T10:30:00+05:30",
    )
    svc.create_supplier(SupplierCreate(supplier_id="SUP-1", name="Apex Agro"))
    svc.create_product(
        Product(
            sku="SEED-COT-01",
            name="Hybrid Cotton Seed BG-II",
            category="seed",
            unit="packet",
            pack_size="450g",
            selling_price=Decimal("840"),
            reorder_level=Decimal("5"),
        )
    )
    svc.record_purchase(
        PurchaseRequest(
            request_id="pur-exp-1",
            supplier_id="SUP-1",
            lines=[
                PurchaseLineRequest(
                    sku="SEED-COT-01",
                    batch_no="B-EARLY",
                    expiry_date=date(2027, 2, 1),
                    cost_price=Decimal("600"),
                    qty=Decimal("4"),
                ),
                PurchaseLineRequest(
                    sku="SEED-COT-01",
                    batch_no="B-LATE",
                    expiry_date=date(2027, 8, 1),
                    cost_price=Decimal("620"),
                    qty=Decimal("6"),
                ),
            ],
        )
    )
    return repo, svc


def test_export_fefo_split_usd_and_duplicate_guard() -> None:
    repo, svc = make_export_service()

    req = ExportRequest(
        request_id="exp-req-1",
        shipment_no="SHP-2026-001",
        ship_to_country="Kenya",
        customer_name="Nairobi Agri Imports Ltd",
        fx_rate_inr_per_usd=Decimal("84"),
        lines=[
            ExportLineRequest(
                sku="SEED-COT-01",
                qty=Decimal("7"),
                unit_price_usd=Decimal("10.50"),
            )
        ],
    )
    res = svc.record_export(req, user_email="admin@local")
    assert not res.duplicate
    assert not res.recovered
    assert [(a.batch_no, a.qty, a.amount_usd) for a in res.allocations] == [
        ("B-EARLY", Decimal("4.000"), Decimal("42.00")),
        ("B-LATE", Decimal("3.000"), Decimal("31.50")),
    ]
    assert res.total_amount_usd == Decimal("73.50")
    assert len(repo.list_exports()) == 2
    assert all(e.shipment_no == "SHP-2026-001" for e in repo.list_exports())
    assert all(e.ship_to_country == "Kenya" for e in repo.list_exports())
    assert all(e.customer_name == "Nairobi Agri Imports Ltd" for e in repo.list_exports())
    assert all(e.user_email == "admin@local" for e in repo.list_exports())

    # Duplicate submission must not double-deduct stock or append duplicate export rows.
    dup = svc.record_export(req, user_email="admin@local")
    assert dup.duplicate is True
    assert len(repo.list_exports()) == 2
    assert len([m for m in repo.list_movements() if m.type == "sale"]) == 2


def test_export_partial_failure_recovers_without_double_deduction() -> None:
    repo, svc = make_export_service()
    repo.fail_next_append_exports = 1

    req = ExportRequest(
        request_id="exp-flaky",
        shipment_no="SHP-2026-002",
        ship_to_country="UAE",
        customer_name="Al Noor Farming Trading",
        fx_rate_inr_per_usd=Decimal("84"),
        lines=[ExportLineRequest(sku="SEED-COT-01", qty=Decimal("5"))],
    )
    with pytest.raises(PartialWriteError, match="exp-flaky"):
        svc.record_export(req)

    # Movements were written (2 FEFO splits), Exports failed.
    assert len([m for m in repo.list_movements() if m.type == "sale"]) == 2
    assert len(repo.list_exports()) == 0

    recovered = svc.record_export(req)
    assert recovered.recovered is True
    assert not recovered.duplicate
    assert len([m for m in repo.list_movements() if m.type == "sale"]) == 2
    assert len(repo.list_exports()) == 2
    assert recovered.total_amount_usd == Decimal("50.00")


def test_export_insufficient_stock_blocked() -> None:
    repo, svc = make_export_service()
    with pytest.raises(ConflictError, match="Insufficient"):
        svc.record_export(
            ExportRequest(
                request_id="exp-too-big",
                shipment_no="SHP-2026-999",
                ship_to_country="Nepal",
                customer_name="Kathmandu Seeds",
                lines=[ExportLineRequest(sku="SEED-COT-01", qty=Decimal("11"))],
            )
        )
    assert len(repo.list_exports()) == 0


def test_export_api_roles_and_csv(tmp_path: Path) -> None:
    repo, svc = make_export_service()
    repo.add_user(User(email="staff@local", name="staff", role="staff", active=True))
    repo.add_user(User(email="viewer@local", name="viewer", role="viewer", active=True))
    pw = PasswordStore(tmp_path / "auth.json")
    pw.set_password("staff@local", "staff123")
    pw.set_password("viewer@local", "viewer123")
    settings = Settings(
        google_key_file="",
        sheet_id="",
        storage_backend="excel",
        auth_enabled=True,
        auth_secret="test-export-secret",
    )
    client = TestClient(create_app(service=svc, settings=settings, password_store=pw))

    # Staff can preview and create export
    assert (
        client.post(
            "/api/auth/login", json={"username": "staff", "password": "staff123"}
        ).status_code
        == 200
    )
    r = client.post(
        "/api/exports/preview",
        json={"fx_rate_inr_per_usd": "84", "lines": [{"sku": "SEED-COT-01", "qty": "5"}]},
    )
    assert r.status_code == 200
    assert r.json()["total_amount_usd"] == "50.00"

    r = client.post(
        "/api/exports",
        json={
            "request_id": "api-exp-1",
            "shipment_no": "SHP-2026-010",
            "ship_to_country": "Sri Lanka",
            "customer_name": "Lanka Green Agro",
            "fx_rate_inr_per_usd": "84",
            "lines": [{"sku": "SEED-COT-01", "qty": "5"}],
        },
    )
    assert r.status_code == 201
    assert r.json()["total_amount_usd"] == "50.00"

    r = client.get("/api/exports")
    assert r.status_code == 200
    assert len(r.json()) == 2
    assert r.json()[0]["ship_to_country"] == "Sri Lanka"

    r = client.get("/api/reports/exports/csv")
    assert r.status_code == 200
    assert "amount_usd" in r.text
    assert "Lanka Green Agro" in r.text

    # Viewer can read but cannot create exports
    client.post("/api/auth/logout")
    client.post("/api/auth/login", json={"username": "viewer", "password": "viewer123"})
    assert client.get("/api/exports").status_code == 200
    assert (
        client.post(
            "/api/exports",
            json={
                "request_id": "viewer-exp",
                "shipment_no": "SHP-NO",
                "ship_to_country": "Nepal",
                "customer_name": "Blocked",
                "lines": [{"sku": "SEED-COT-01", "qty": "1"}],
            },
        ).status_code
        == 403
    )
