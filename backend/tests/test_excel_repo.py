"""Tests for ExcelRepository (local .xlsx storage backend)."""

from __future__ import annotations

from datetime import date
from decimal import Decimal
from pathlib import Path

import openpyxl

from app.models import ProductUpdate, SaleLineRequest, SaleRequest
from app.repository import (
    BATCHES_TAB,
    MOVEMENTS_TAB,
    PRODUCTS_TAB,
    STOCK_TAB,
    SUPPLIERS_TAB,
    TAB_HEADERS,
    ExcelRepository,
    setup_excel_workbook,
)
from app.service import InventoryService
from scripts.seed_sheet import seed_repository


def test_excel_setup_seed_idempotency_and_fefo(tmp_path: Path) -> None:
    xlsx = tmp_path / "inventory.xlsx"
    actions = setup_excel_workbook(path=xlsx)
    assert xlsx.exists()
    assert any("Created tab" in a for a in actions)

    repo = ExcelRepository(xlsx)
    ok, detail = repo.health_check()
    assert ok is True
    assert detail is None

    # Verify exact tabs and row-1 headers + Stock formulas exist.
    wb = openpyxl.load_workbook(xlsx, data_only=False)
    try:
        for tab_name, headers in TAB_HEADERS.items():
            assert tab_name in wb.sheetnames
            actual = tuple(wb[tab_name].cell(row=1, column=c).value for c in range(1, len(headers) + 1))
            assert actual == headers
        assert str(wb[STOCK_TAB]["A2"].value).startswith("=IF(Batches!A2")
        assert "SUMIF(Movements!" in str(wb[STOCK_TAB]["B2"].value)
    finally:
        wb.close()

    # Seed realistic dataset (10 suppliers, 25 products, 35 batches, 100 movements).
    added_first = seed_repository(repo)
    assert added_first == {
        "suppliers": 10,
        "products": 25,
        "batches": 35,
        "movements": 100,
    }
    # Second seed run must be strictly idempotent.
    added_second = seed_repository(repo)
    assert added_second == {
        "suppliers": 0,
        "products": 0,
        "batches": 0,
        "movements": 0,
    }

    # Verify InventoryService reads and updates cleanly against ExcelRepository.
    svc = InventoryService(repo, today_provider=lambda: date(2026, 12, 22))
    dash = svc.get_dashboard()
    assert dash.total_products == 25
    assert dash.total_suppliers == 10

    # Product update persists in place.
    orig = next(p for p in repo.list_products() if p.sku == "SPIC-TUR-01")
    svc.update_product(
        orig.sku,
        ProductUpdate(
            name=orig.name,
            category=orig.category,
            unit=orig.unit,
            pack_size=orig.pack_size,
            hsn_code=orig.hsn_code,
            gst_rate=orig.gst_rate,
            selling_price=Decimal("4700.00"),
            reorder_level=orig.reorder_level,
        ),
    )
    reloaded = next(p for p in repo.list_products() if p.sku == "SPIC-TUR-01")
    assert reloaded.selling_price == Decimal("4700")

    # FEFO sale appends movement rows without touching Stock formulas.
    sale = svc.record_sale(
        SaleRequest(
            request_id="xl-sale-1",
            lines=[SaleLineRequest(sku="SPIC-TUR-01", qty=Decimal("2"))],
        )
    )
    assert not sale.duplicate
    assert len(repo.list_movements()) >= 101

    wb_after = openpyxl.load_workbook(xlsx, data_only=False)
    try:
        assert wb_after[PRODUCTS_TAB].max_row == 26
        assert wb_after[SUPPLIERS_TAB].max_row == 11
        assert wb_after[BATCHES_TAB].max_row == 36
        assert wb_after[MOVEMENTS_TAB].max_row == 101 + len(sale.movements)
        assert "SUMIF(Movements!" in str(wb_after[STOCK_TAB]["B2"].value)
    finally:
        wb_after.close()
