"""Unit tests for FEFO, expiry, negative stock, duplicate prevention, and recovery."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

import pytest

from app.models import (
    AdjustmentRequest,
    Product,
    PurchaseLineRequest,
    PurchaseRequest,
    SaleLineRequest,
    SaleRequest,
    SupplierCreate,
)
from app.service import (
    ConflictError,
    InventoryService,
    PartialWriteError,
    ValidationError,
    compute_batch_quantities,
)
from tests.fake_repository import FakeRepository

TODAY = date(2026, 6, 15)


def make_service() -> tuple[FakeRepository, InventoryService]:
    repo = FakeRepository()
    svc = InventoryService(
        repo,
        user_email="dealer@local",
        today_provider=lambda: TODAY,
        now_provider=lambda: "2026-06-15T10:30:00+05:30",
    )
    svc.create_supplier(
        SupplierCreate(
            supplier_id="SUP-1",
            name="Kisan Agro Distributors",
            phone="9876543210",
            gstin="27AABCU9603R1ZM",
            licence_no="MH-AGR-001",
        )
    )
    svc.create_product(
        Product(
            sku="SEED-001",
            name="Organic Turmeric Powder",
            category="spices",
            unit="bag",
            pack_size="25kg",
            hsn_code="0910",
            gst_rate=Decimal("5"),
            selling_price=Decimal("850"),
            reorder_level=Decimal("10"),
        )
    )
    svc.create_product(
        Product(
            sku="FERT-001",
            name="Organic Moringa Leaf Powder",
            category="herbs",
            unit="drum",
            pack_size="20kg",
            hsn_code="1211",
            gst_rate=Decimal("5"),
            selling_price=Decimal("266.50"),
            reorder_level=Decimal("20"),
        )
    )
    return repo, svc


def test_fefo_splits_across_batches_and_puts_no_expiry_last() -> None:
    repo, svc = make_service()

    # Purchase in non-FEFO order: no expiry, later expiry, earlier expiry.
    svc.record_purchase(
        PurchaseRequest(
            request_id="pur-noexp",
            supplier_id="SUP-1",
            lines=[
                PurchaseLineRequest(
                    sku="SEED-001",
                    batch_no="B-NOEXP",
                    mfg_date=date(2026, 1, 1),
                    expiry_date=None,
                    cost_price=Decimal("700"),
                    qty=Decimal("5"),
                )
            ],
        )
    )
    svc.record_purchase(
        PurchaseRequest(
            request_id="pur-late",
            supplier_id="SUP-1",
            lines=[
                PurchaseLineRequest(
                    sku="SEED-001",
                    batch_no="B-LATE",
                    mfg_date=date(2026, 2, 1),
                    expiry_date=date(2026, 12, 31),
                    cost_price=Decimal("710"),
                    qty=Decimal("4"),
                )
            ],
        )
    )
    svc.record_purchase(
        PurchaseRequest(
            request_id="pur-early",
            supplier_id="SUP-1",
            lines=[
                PurchaseLineRequest(
                    sku="SEED-001",
                    batch_no="B-EARLY",
                    mfg_date=date(2026, 1, 10),
                    expiry_date=date(2026, 8, 1),
                    cost_price=Decimal("705"),
                    qty=Decimal("3"),
                )
            ],
        )
    )

    result = svc.record_sale(
        SaleRequest(
            request_id="sale-1",
            lines=[SaleLineRequest(sku="SEED-001", qty=Decimal("9"))],
        )
    )
    assert not result.duplicate
    assert [(a.batch_no, a.qty) for a in result.allocations] == [
        ("B-EARLY", Decimal("3.000")),
        ("B-LATE", Decimal("4.000")),
        ("B-NOEXP", Decimal("2.000")),
    ]

    qty_map = compute_batch_quantities(repo.list_movements())
    assert qty_map["BAT::pur-early::L0"] == Decimal("0.000")
    assert qty_map["BAT::pur-late::L0"] == Decimal("0.000")
    assert qty_map["BAT::pur-noexp::L0"] == Decimal("3.000")


def test_expired_batches_are_skipped_and_cannot_be_sold() -> None:
    repo, svc = make_service()
    # Expired yesterday (2026-06-14)
    svc.record_purchase(
        PurchaseRequest(
            request_id="pur-exp",
            supplier_id="SUP-1",
            lines=[
                PurchaseLineRequest(
                    sku="SEED-001",
                    batch_no="B-OLD",
                    mfg_date=date(2025, 6, 1),
                    expiry_date=date(2026, 6, 14),
                    cost_price=Decimal("600"),
                    qty=Decimal("10"),
                )
            ],
        )
    )
    # Expires today (2026-06-15) -> still sellable on expiry date
    svc.record_purchase(
        PurchaseRequest(
            request_id="pur-today",
            supplier_id="SUP-1",
            lines=[
                PurchaseLineRequest(
                    sku="SEED-001",
                    batch_no="B-TODAY",
                    mfg_date=date(2025, 6, 15),
                    expiry_date=TODAY,
                    cost_price=Decimal("650"),
                    qty=Decimal("4"),
                )
            ],
        )
    )

    with pytest.raises(ConflictError, match="Insufficient non-expired stock"):
        svc.record_sale(
            SaleRequest(
                request_id="sale-too-much",
                lines=[SaleLineRequest(sku="SEED-001", qty=Decimal("5"))],
            )
        )
    # Nothing should have been written.
    assert len([m for m in repo.list_movements() if m.type == "sale"]) == 0

    ok_sale = svc.record_sale(
        SaleRequest(
            request_id="sale-ok",
            lines=[SaleLineRequest(sku="SEED-001", qty=Decimal("4"))],
        )
    )
    assert [(a.batch_no, a.qty) for a in ok_sale.allocations] == [
        ("B-TODAY", Decimal("4.000"))
    ]


def test_multiline_sale_validates_all_lines_before_writing_any() -> None:
    repo, svc = make_service()
    svc.record_purchase(
        PurchaseRequest(
            request_id="pur-multi",
            supplier_id="SUP-1",
            lines=[
                PurchaseLineRequest(
                    sku="SEED-001",
                    batch_no="S1",
                    expiry_date=date(2026, 10, 1),
                    cost_price=Decimal("700"),
                    qty=Decimal("5"),
                ),
                PurchaseLineRequest(
                    sku="FERT-001",
                    batch_no="F1",
                    expiry_date=None,
                    cost_price=Decimal("240"),
                    qty=Decimal("2"),
                ),
            ],
        )
    )
    before_count = len(repo.list_movements())

    # Line 1 valid, line 2 exceeds stock -> entire sale rejected atomically.
    with pytest.raises(ConflictError, match="Line 2"):
        svc.record_sale(
            SaleRequest(
                request_id="sale-atomic",
                lines=[
                    SaleLineRequest(sku="SEED-001", qty=Decimal("3")),
                    SaleLineRequest(sku="FERT-001", qty=Decimal("3")),
                ],
            )
        )
    assert len(repo.list_movements()) == before_count

    # Two lines for the same SKU must not double-allocate the same batch.
    with pytest.raises(ConflictError, match="Line 2"):
        svc.record_sale(
            SaleRequest(
                request_id="sale-same-sku",
                lines=[
                    SaleLineRequest(sku="SEED-001", qty=Decimal("4")),
                    SaleLineRequest(sku="SEED-001", qty=Decimal("2")),
                ],
            )
        )
    assert len(repo.list_movements()) == before_count


def test_duplicate_request_ids_do_not_create_duplicate_rows() -> None:
    repo, svc = make_service()

    # Duplicate purchase
    pur_req = PurchaseRequest(
        request_id="req-pur-1",
        supplier_id="SUP-1",
        lines=[
            PurchaseLineRequest(
                sku="FERT-001",
                batch_no="U-01",
                expiry_date=None,
                cost_price=Decimal("240"),
                qty=Decimal("10"),
            )
        ],
    )
    first_pur = svc.record_purchase(pur_req)
    second_pur = svc.record_purchase(pur_req)
    assert not first_pur.duplicate
    assert second_pur.duplicate
    assert len(repo.list_batches()) == 1
    assert len(repo.list_movements()) == 1

    # Prefix collision guard: "req-pur" vs "req-pur-1" must NOT collide.
    prefix_pur = svc.record_purchase(
        PurchaseRequest(
            request_id="req-pur",
            supplier_id="SUP-1",
            lines=[
                PurchaseLineRequest(
                    sku="FERT-001",
                    batch_no="U-02",
                    expiry_date=None,
                    cost_price=Decimal("240"),
                    qty=Decimal("5"),
                )
            ],
        )
    )
    assert not prefix_pur.duplicate
    assert len(repo.list_batches()) == 2

    # Duplicate sale
    sale_req = SaleRequest(
        request_id="req-sale-1",
        lines=[SaleLineRequest(sku="FERT-001", qty=Decimal("4"))],
    )
    first_sale = svc.record_sale(sale_req)
    second_sale = svc.record_sale(sale_req)
    assert not first_sale.duplicate
    assert second_sale.duplicate
    assert len([m for m in repo.list_movements() if m.type == "sale"]) == 1

    # Duplicate adjustment
    adj_req = AdjustmentRequest(
        request_id="req-adj-1",
        batch_id="BAT::req-pur-1::L0",
        qty=Decimal("-2"),
        reason="Damaged bag during unloading",
    )
    first_adj = svc.record_adjustment(adj_req)
    second_adj = svc.record_adjustment(adj_req)
    assert not first_adj.duplicate
    assert second_adj.duplicate
    assert first_adj.reason == "Damaged bag during unloading"
    assert first_adj.reason_persisted is False
    assert len([m for m in repo.list_movements() if m.type == "adjustment"]) == 1


def test_adjustment_blocks_negative_stock() -> None:
    _, svc = make_service()
    svc.record_purchase(
        PurchaseRequest(
            request_id="pur-adj",
            supplier_id="SUP-1",
            lines=[
                PurchaseLineRequest(
                    sku="SEED-001",
                    batch_no="B-ADJ",
                    expiry_date=date(2026, 11, 1),
                    cost_price=Decimal("700"),
                    qty=Decimal("5"),
                )
            ],
        )
    )
    with pytest.raises(ConflictError, match="negative"):
        svc.record_adjustment(
            AdjustmentRequest(
                request_id="adj-neg",
                batch_id="BAT::pur-adj::L0",
                qty=Decimal("-6"),
                reason="Count mismatch",
            )
        )

    res = svc.record_adjustment(
        AdjustmentRequest(
            request_id="adj-ok",
            batch_id="BAT::pur-adj::L0",
            qty=Decimal("-5"),
            reason="Sample packets given to demo plot",
        )
    )
    assert res.new_qty == Decimal("0.000")


def test_partial_purchase_failure_recovers_on_retry_without_duplicate_batch() -> None:
    repo, svc = make_service()
    req = PurchaseRequest(
        request_id="pur-flaky",
        supplier_id="SUP-1",
        lines=[
            PurchaseLineRequest(
                sku="SEED-001",
                batch_no="B-FLAKY",
                expiry_date=date(2026, 12, 1),
                cost_price=Decimal("720"),
                qty=Decimal("8"),
            )
        ],
    )
    repo.fail_next_append_movements = 1

    with pytest.raises(PartialWriteError, match="pur-flaky"):
        svc.record_purchase(req)

    # Batch was written, movement was not, cache was invalidated.
    assert len(repo.list_batches()) == 1
    assert len(repo.list_movements()) == 0
    assert repo.cache_invalidations >= 1

    # Retrying the same request_id reuses the batch and appends only the missing movement.
    recovered = svc.record_purchase(req)
    assert not recovered.duplicate
    assert recovered.recovered is True
    assert len(repo.list_batches()) == 1
    assert len(repo.list_movements()) == 1
    assert compute_batch_quantities(repo.list_movements())["BAT::pur-flaky::L0"] == Decimal(
        "8.000"
    )


def test_dashboard_and_csv_export() -> None:
    _, svc = make_service()
    # SEED-001: 1 expired (5), 1 expiring in 30 days (4) -> sellable=4 <= reorder 10 (low stock!)
    # FERT-001: 0 stock <= reorder 20 (low stock!)
    svc.record_purchase(
        PurchaseRequest(
            request_id="pur-d1",
            supplier_id="SUP-1",
            lines=[
                PurchaseLineRequest(
                    sku="SEED-001",
                    batch_no="EXP",
                    expiry_date=date(2026, 5, 1),
                    cost_price=Decimal("700"),
                    qty=Decimal("5"),
                ),
                PurchaseLineRequest(
                    sku="SEED-001",
                    batch_no="SOON",
                    expiry_date=date(2026, 7, 15),
                    cost_price=Decimal("700"),
                    qty=Decimal("4"),
                ),
            ],
        )
    )
    dash = svc.get_dashboard()
    assert dash.expired_batch_count == 1
    assert dash.expiring_soon_count == 1
    assert dash.low_stock_count == 2

    filename, csv_text = svc.export_report_csv("expiry")
    assert filename == "expiry_2026-06-15.csv"
    assert "EXP" in csv_text
    assert "SOON" in csv_text
    assert "expired" in csv_text
    assert "expiring_soon" in csv_text

    sup_rows = svc.get_report_rows("suppliers")
    assert len(sup_rows) == 1
    assert sup_rows[0]["supplier_id"] == "SUP-1"
    assert sup_rows[0]["product_count"] == "1"
    assert sup_rows[0]["products_supplied"] == "Organic Turmeric Powder"
    assert sup_rows[0]["active_batches"] == "2"
    assert sup_rows[0]["total_qty_in_stock"] == "9"
    assert sup_rows[0]["stock_value_at_cost"] == "6300"

    sup_file, sup_csv = svc.export_report_csv("suppliers")
    assert sup_file == "suppliers_2026-06-15.csv"
    assert "products_supplied" in sup_csv
    assert "Organic Turmeric Powder" in sup_csv


def test_invalid_request_id_rejected() -> None:
    _, svc = make_service()
    with pytest.raises(ValidationError, match="request_id"):
        svc.record_purchase(
            PurchaseRequest(
                request_id="bad::id",
                supplier_id="SUP-1",
                lines=[
                    PurchaseLineRequest(
                        sku="SEED-001",
                        batch_no="B1",
                        cost_price=Decimal("700"),
                        qty=Decimal("1"),
                    )
                ],
            )
        )
