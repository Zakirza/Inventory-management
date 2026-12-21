"""FastAPI endpoint smoke and contract tests using FakeRepository."""

from __future__ import annotations

from datetime import date

from fastapi.testclient import TestClient

from app.main import create_app
from app.service import InventoryService
from tests.fake_repository import FakeRepository


def make_client() -> tuple[TestClient, FakeRepository]:
    repo = FakeRepository()
    svc = InventoryService(
        repo,
        user_email="dealer@local",
        today_provider=lambda: date(2026, 6, 15),
        now_provider=lambda: "2026-06-15T11:00:00+05:30",
    )
    app = create_app(service=svc)
    return TestClient(app), repo


def test_full_api_workflow() -> None:
    client, repo = make_client()

    # Health
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["sheets_connected"] is True

    # Supplier
    r = client.post(
        "/api/suppliers",
        json={
            "name": "GreenHarvest Inputs",
            "phone": "9811122233",
            "gstin": "27AABCG1234R1Z5",
            "licence_no": "LIC-991",
        },
    )
    assert r.status_code == 201
    supplier_id = r.json()["supplier_id"]

    # Product
    r = client.post(
        "/api/products",
        json={
            "sku": "PEST-01",
            "name": "Imidacloprid 17.8% SL",
            "category": "pesticide",
            "unit": "bottle",
            "pack_size": "250ml",
            "hsn_code": "3808",
            "gst_rate": "18",
            "selling_price": "420",
            "reorder_level": "5",
        },
    )
    assert r.status_code == 201

    # Duplicate SKU -> 409
    r = client.post(
        "/api/products",
        json={
            "sku": "PEST-01",
            "name": "Duplicate",
            "category": "pesticide",
            "unit": "bottle",
            "pack_size": "250ml",
            "selling_price": "400",
        },
    )
    assert r.status_code == 409

    # Purchase (partial failure -> 502, then retry succeeds)
    repo.fail_next_append_movements = 1
    pur_body = {
        "request_id": "api-pur-1",
        "supplier_id": supplier_id,
        "lines": [
            {
                "sku": "PEST-01",
                "batch_no": "IM-100",
                "mfg_date": "2026-01-01",
                "expiry_date": "2026-08-01",
                "cost_price": "320",
                "qty": "6",
            }
        ],
    }
    r = client.post("/api/purchases", json=pur_body)
    assert r.status_code == 502
    assert r.json()["retryable_with_same_request_id"] is True

    r = client.post("/api/purchases", json=pur_body)
    assert r.status_code == 201
    assert r.json()["recovered"] is True

    # Preview sale
    r = client.post(
        "/api/sales/preview", json={"lines": [{"sku": "PEST-01", "qty": "2"}]}
    )
    assert r.status_code == 200
    assert r.json()["total_amount"] == "840.00"

    # Record sale
    r = client.post(
        "/api/sales",
        json={"request_id": "api-sale-1", "lines": [{"sku": "PEST-01", "qty": "2"}]},
    )
    assert r.status_code == 201
    assert r.json()["duplicate"] is False

    # Repeat sale -> idempotent
    r = client.post(
        "/api/sales",
        json={"request_id": "api-sale-1", "lines": [{"sku": "PEST-01", "qty": "2"}]},
    )
    assert r.status_code == 201
    assert r.json()["duplicate"] is True

    # Adjustment -> reason echoed, not persisted
    r = client.post(
        "/api/adjustments",
        json={
            "request_id": "api-adj-1",
            "batch_id": "BAT::api-pur-1::L0",
            "qty": "-1",
            "reason": "Leaked cap",
        },
    )
    assert r.status_code == 201
    assert r.json()["reason"] == "Leaked cap"
    assert r.json()["reason_persisted"] is False
    assert r.json()["new_qty"] == "3.000"

    # Negative adjustment -> 409
    r = client.post(
        "/api/adjustments",
        json={
            "request_id": "api-adj-neg",
            "batch_id": "BAT::api-pur-1::L0",
            "qty": "-5",
            "reason": "Too big",
        },
    )
    assert r.status_code == 409

    # Dashboard (3 left <= reorder 5; expiring 2026-08-01 within 90 days of 2026-06-15)
    r = client.get("/api/dashboard")
    assert r.status_code == 200
    dash = r.json()
    assert dash["low_stock_count"] == 1
    assert dash["expiring_soon_count"] == 1

    # CSV export
    r = client.get("/api/reports/batch_stock/csv")
    assert r.status_code == 200
    assert "text/csv" in r.headers["content-type"]
    assert "IM-100" in r.text
