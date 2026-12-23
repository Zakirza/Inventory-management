"""Idempotent script to seed realistic Indian agri-input sample data into Google Sheets.

Creates:
  - 25 Products (seeds, fertilisers, pesticides)
  - 10 Suppliers (Indian agri-input distributors)
  - 35 Batches (mix of expired, expiring <= 90 days, OK, and no-expiry)
  - 100 Movements (append-only purchases, sales, and adjustments; never negative)

Writes strictly through InventoryRepository (RAW values; never writes to Stock or Users).

Usage (from project root):
    backend\\.venv\\Scripts\\python.exe backend\\scripts\\seed_sheet.py
"""

from __future__ import annotations

import random
import sys
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

_BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(_BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(_BACKEND_DIR))

from app.auth import PasswordStore  # noqa: E402
from app.config import IST, Settings, today_ist  # noqa: E402
from app.models import (  # noqa: E402
    Batch,
    ExportLineRequest,
    ExportRequest,
    Movement,
    Product,
    Supplier,
    User,
    quantize_price,
    quantize_qty,
)
from app.repository import (  # noqa: E402
    ExcelRepository,
    GoogleSheetsRepository,
    InventoryRepository,
    RepositoryError,
    setup_excel_workbook,
    setup_spreadsheet,
)
from app.service import ConflictError, InventoryService, compute_batch_quantities  # noqa: E402

SAMPLE_SUPPLIERS: list[Supplier] = [
    Supplier(supplier_id="SUP-001", name="Mahyco Seeds Distribution", phone="9822011001", gstin="27AAACM1234A1Z1", licence_no="MH-SD-1001"),
    Supplier(supplier_id="SUP-002", name="IFFCO Regional Depot", phone="9822011002", gstin="27AAACI2345B1Z2", licence_no="MH-FT-2002"),
    Supplier(supplier_id="SUP-003", name="Coromandel Agro Inputs", phone="9822011003", gstin="27AAACC3456C1Z3", licence_no="MH-FT-2003"),
    Supplier(supplier_id="SUP-004", name="UPL Crop Protection", phone="9822011004", gstin="27AAACU4567D1Z4", licence_no="MH-PS-3004"),
    Supplier(supplier_id="SUP-005", name="Bayer Agri Solutions", phone="9822011005", gstin="27AAACB5678E1Z5", licence_no="MH-PS-3005"),
    Supplier(supplier_id="SUP-006", name="Syngenta India Supply", phone="9822011006", gstin="27AAACS6789F1Z6", licence_no="MH-PS-3006"),
    Supplier(supplier_id="SUP-007", name="Kaveri Seed Agencies", phone="9822011007", gstin="27AAACK7890G1Z7", licence_no="MH-SD-1007"),
    Supplier(supplier_id="SUP-008", name="RCF Fertiliser House", phone="9822011008", gstin="27AAACR8901H1Z8", licence_no="MH-FT-2008"),
    Supplier(supplier_id="SUP-009", name="PI Industries Trade", phone="9822011009", gstin="27AAACP9012J1Z9", licence_no="MH-PS-3009"),
    Supplier(supplier_id="SUP-010", name="Deccan Krishi Kendra", phone="9822011010", gstin="27AAACD0123K1Z0", licence_no="MH-AG-4010"),
]

SAMPLE_PRODUCTS: list[Product] = [
    # Seeds (9)
    Product(sku="SEED-COT-01", name="Hybrid Cotton Seed BG-II", category="seed", unit="packet", pack_size="450g", hsn_code="1207", gst_rate=Decimal("0"), selling_price=Decimal("864"), reorder_level=Decimal("20")),
    Product(sku="SEED-SOY-02", name="Soybean Seed JS-335", category="seed", unit="bag", pack_size="30kg", hsn_code="1201", gst_rate=Decimal("0"), selling_price=Decimal("2450"), reorder_level=Decimal("10")),
    Product(sku="SEED-WHT-03", name="Wheat Seed HD-2967", category="seed", unit="bag", pack_size="40kg", hsn_code="1001", gst_rate=Decimal("0"), selling_price=Decimal("1680"), reorder_level=Decimal("12")),
    Product(sku="SEED-PAD-04", name="Paddy Seed BPT-5204", category="seed", unit="bag", pack_size="25kg", hsn_code="1006", gst_rate=Decimal("0"), selling_price=Decimal("1520"), reorder_level=Decimal("10")),
    Product(sku="SEED-MZE-05", name="Hybrid Maize Seed NK-6240", category="seed", unit="packet", pack_size="5kg", hsn_code="1005", gst_rate=Decimal("0"), selling_price=Decimal("1350"), reorder_level=Decimal("15")),
    Product(sku="SEED-TUR-06", name="Tur (Pigeon Pea) BSMR-736", category="seed", unit="packet", pack_size="2kg", hsn_code="0713", gst_rate=Decimal("0"), selling_price=Decimal("420"), reorder_level=Decimal("15")),
    Product(sku="SEED-ONI-07", name="Red Onion Seed N-53", category="seed", unit="tin", pack_size="500g", hsn_code="1209", gst_rate=Decimal("0"), selling_price=Decimal("980"), reorder_level=Decimal("8")),
    Product(sku="SEED-TOM-08", name="Hybrid Tomato Seed Abhinav", category="seed", unit="pouch", pack_size="10g", hsn_code="1209", gst_rate=Decimal("0"), selling_price=Decimal("480"), reorder_level=Decimal("20")),
    Product(sku="SEED-CHI-09", name="Hybrid Chilli Seed Teja", category="seed", unit="pouch", pack_size="10g", hsn_code="1209", gst_rate=Decimal("0"), selling_price=Decimal("520"), reorder_level=Decimal("18")),
    # Fertilisers (8)
    Product(sku="FERT-URE-01", name="Neem Coated Urea", category="fertiliser", unit="bag", pack_size="45kg", hsn_code="3102", gst_rate=Decimal("5"), selling_price=Decimal("266.50"), reorder_level=Decimal("40")),
    Product(sku="FERT-DAP-02", name="DAP 18-46-0", category="fertiliser", unit="bag", pack_size="50kg", hsn_code="3105", gst_rate=Decimal("5"), selling_price=Decimal("1350"), reorder_level=Decimal("30")),
    Product(sku="FERT-MOP-03", name="MOP Muriate of Potash", category="fertiliser", unit="bag", pack_size="50kg", hsn_code="3104", gst_rate=Decimal("5"), selling_price=Decimal("1650"), reorder_level=Decimal("20")),
    Product(sku="FERT-NPK-04", name="NPK 10-26-26", category="fertiliser", unit="bag", pack_size="50kg", hsn_code="3105", gst_rate=Decimal("5"), selling_price=Decimal("1470"), reorder_level=Decimal("25")),
    Product(sku="FERT-SSP-05", name="SSP Single Super Phosphate", category="fertiliser", unit="bag", pack_size="50kg", hsn_code="3103", gst_rate=Decimal("5"), selling_price=Decimal("460"), reorder_level=Decimal("30")),
    Product(sku="FERT-NUR-06", name="Nano Urea Liquid", category="fertiliser", unit="bottle", pack_size="500ml", hsn_code="3102", gst_rate=Decimal("5"), selling_price=Decimal("225"), reorder_level=Decimal("30")),
    Product(sku="FERT-ZNC-07", name="Zinc Sulphate 33% Monohydrate", category="fertiliser", unit="bag", pack_size="5kg", hsn_code="2833", gst_rate=Decimal("12"), selling_price=Decimal("440"), reorder_level=Decimal("15")),
    Product(sku="FERT-WSF-08", name="Water Soluble NPK 19-19-19", category="fertiliser", unit="packet", pack_size="1kg", hsn_code="3105", gst_rate=Decimal("18"), selling_price=Decimal("175"), reorder_level=Decimal("25")),
    # Pesticides (8)
    Product(sku="PEST-IMI-01", name="Imidacloprid 17.8% SL", category="pesticide", unit="bottle", pack_size="250ml", hsn_code="3808", gst_rate=Decimal("18"), selling_price=Decimal("420"), reorder_level=Decimal("15")),
    Product(sku="PEST-CHL-02", name="Chlorpyrifos 20% EC", category="pesticide", unit="bottle", pack_size="1L", hsn_code="3808", gst_rate=Decimal("18"), selling_price=Decimal("490"), reorder_level=Decimal("12")),
    Product(sku="PEST-GLY-03", name="Glyphosate 41% SL", category="pesticide", unit="bottle", pack_size="1L", hsn_code="3808", gst_rate=Decimal("18"), selling_price=Decimal("540"), reorder_level=Decimal("15")),
    Product(sku="PEST-MAN-04", name="Mancozeb 75% WP Fungicide", category="pesticide", unit="packet", pack_size="500g", hsn_code="3808", gst_rate=Decimal("18"), selling_price=Decimal("265"), reorder_level=Decimal("20")),
    Product(sku="PEST-THI-05", name="Thiamethoxam 25% WG", category="pesticide", unit="packet", pack_size="100g", hsn_code="3808", gst_rate=Decimal("18"), selling_price=Decimal("210"), reorder_level=Decimal("18")),
    Product(sku="PEST-EMA-06", name="Emamectin Benzoate 5% SG", category="pesticide", unit="packet", pack_size="100g", hsn_code="3808", gst_rate=Decimal("18"), selling_price=Decimal("320"), reorder_level=Decimal("16")),
    Product(sku="PEST-AZO-07", name="Azoxystrobin 23% SC", category="pesticide", unit="bottle", pack_size="250ml", hsn_code="3808", gst_rate=Decimal("18"), selling_price=Decimal("1080"), reorder_level=Decimal("8")),
    Product(sku="PEST-PEN-08", name="Pendimethalin 30% EC", category="pesticide", unit="bottle", pack_size="1L", hsn_code="3808", gst_rate=Decimal("18"), selling_price=Decimal("640"), reorder_level=Decimal("10")),
]


def build_seed_data(
    ref_date: date | None = None,
    user_email: str = "dealer@local",
) -> tuple[list[Supplier], list[Product], list[Batch], list[Movement]]:
    """Build deterministic seed dataset with exactly 100 Movement records."""
    today = ref_date or today_ist()
    rng = random.Random(20261222)

    suppliers = list(SAMPLE_SUPPLIERS)
    products = list(SAMPLE_PRODUCTS)
    product_map = {p.sku: p for p in products}

    # 35 batches covering all 25 SKUs + extra batches for FEFO demonstration.
    # Expiry offsets include expired (<0), expiring soon (0..90), OK (>90), and None.
    batch_specs: list[tuple[str, str, str, int, int | None, Decimal]] = []
    expiry_cycle: list[int | None] = [
        -45, -12, 18, 42, 75, 160, 280, 400, None, 220,
    ]
    supplier_ids_by_cat = {
        "seed": ["SUP-001", "SUP-007", "SUP-010"],
        "fertiliser": ["SUP-002", "SUP-003", "SUP-008"],
        "pesticide": ["SUP-004", "SUP-005", "SUP-006", "SUP-009"],
    }

    for idx, prod in enumerate(products):
        sup_choices = supplier_ids_by_cat[prod.category]
        sup_id = sup_choices[idx % len(sup_choices)]
        cost = quantize_price(prod.selling_price * Decimal("0.80"))
        exp_offset: int | None
        if prod.sku in ("FERT-URE-01", "FERT-MOP-03", "FERT-SSP-05"):
            exp_offset = None  # bulk fertilisers often carry no expiry
        else:
            exp_offset = expiry_cycle[idx % len(expiry_cycle)]
        batch_specs.append((prod.sku, f"B{2601 + idx}", sup_id, 180 + (idx % 6) * 15, exp_offset, cost))

    # Add 10 second batches on popular SKUs to showcase FEFO splitting.
    extra_skus = [
        ("SEED-COT-01", 210),
        ("SEED-SOY-02", 260),
        ("SEED-MZE-05", 65),
        ("FERT-DAP-02", None),
        ("FERT-NUR-06", 310),
        ("PEST-IMI-01", 320),
        ("PEST-CHL-02", 55),
        ("PEST-GLY-03", 380),
        ("PEST-MAN-04", 290),
        ("PEST-EMA-06", 48),
    ]
    for eidx, (sku, exp_offset) in enumerate(extra_skus):
        prod = product_map[sku]
        sup_choices = supplier_ids_by_cat[prod.category]
        sup_id = sup_choices[(eidx + 1) % len(sup_choices)]
        cost = quantize_price(prod.selling_price * Decimal("0.82"))
        batch_specs.append((sku, f"B{2651 + eidx}", sup_id, 60 + eidx * 7, exp_offset, cost))

    batches: list[Batch] = []
    for idx, (sku, batch_no, sup_id, mfg_days_ago, exp_offset, cost) in enumerate(batch_specs, start=1):
        mfg = today - timedelta(days=mfg_days_ago)
        expiry = None if exp_offset is None else today + timedelta(days=exp_offset)
        if expiry is not None and expiry < mfg:
            mfg = expiry - timedelta(days=180)
        batches.append(
            Batch(
                batch_id=f"BAT::SEED-{idx:03d}::L0",
                sku=sku,
                batch_no=batch_no,
                mfg_date=mfg,
                expiry_date=expiry,
                supplier_id=sup_id,
                cost_price=cost,
            )
        )

    # Generate exactly 100 Movements:
    # - 35 initial purchase movements (one per batch)
    # - 15 restock/second purchase movements on selected batches
    # - 42 sale movements (only non-expired batches, never below 0)
    # - 8 adjustment movements (never below 0)
    # Total = 35 + 15 + 42 + 8 = 100 movements.
    movements: list[Movement] = []
    balance: dict[str, Decimal] = {}

    def ts_str(days_ago: int, seq: int) -> str:
        d = today - timedelta(days=max(0, days_ago))
        hour = 9 + (seq % 9)
        minute = (seq * 7) % 60
        return f"{d.isoformat()}T{hour:02d}:{minute:02d}:00+05:30"

    seq = 1
    # 35 initial purchases
    for idx, batch in enumerate(batches):
        base_qty = Decimal(str(rng.choice([25, 30, 40, 50, 60])))
        if batch.expiry_date is not None and batch.expiry_date < today:
            base_qty = Decimal(str(rng.choice([4, 6, 8])))  # modest expired stock left
        mv = Movement(
            movement_id=f"REQ::SEED-PUR-{seq:03d}::L0::S0",
            timestamp=ts_str(95 - (idx % 60), seq),
            batch_id=batch.batch_id,
            type="purchase",
            qty=quantize_qty(base_qty),
            unit_price=batch.cost_price,
            user_email=user_email,
        )
        movements.append(mv)
        balance[batch.batch_id] = mv.qty
        seq += 1

    # 15 additional purchase movements
    for i in range(15):
        batch = batches[i % len(batches)]
        if batch.expiry_date is not None and batch.expiry_date < today:
            batch = batches[(i + 6) % len(batches)]
        add_qty = Decimal(str(rng.choice([10, 15, 20, 25])))
        mv = Movement(
            movement_id=f"REQ::SEED-PUR-{seq:03d}::L0::S0",
            timestamp=ts_str(45 - i * 2, seq),
            batch_id=batch.batch_id,
            type="purchase",
            qty=quantize_qty(add_qty),
            unit_price=batch.cost_price,
            user_email=user_email,
        )
        movements.append(mv)
        balance[batch.batch_id] = balance.get(batch.batch_id, Decimal("0")) + mv.qty
        seq += 1

    # 42 sale movements (leave a few SKUs intentionally low-stock for Dashboard)
    sellable_batches = [
        b for b in batches if b.expiry_date is None or b.expiry_date >= today
    ]
    for i in range(42):
        candidates = [b for b in sellable_batches if balance.get(b.batch_id, Decimal("0")) >= Decimal("4")]
        if not candidates:
            break
        batch = candidates[i % len(candidates)]
        avail = balance[batch.batch_id]
        sell_qty = min(avail - Decimal("1"), Decimal(str(rng.choice([2, 3, 5, 6, 8]))))
        if sell_qty <= 0:
            sell_qty = Decimal("1")
        sell_price = product_map[batch.sku].selling_price
        mv = Movement(
            movement_id=f"REQ::SEED-SAL-{seq:03d}::L0::S0",
            timestamp=ts_str(35 - (i % 34), seq),
            batch_id=batch.batch_id,
            type="sale",
            qty=quantize_qty(-sell_qty),
            unit_price=quantize_price(sell_price),
            user_email=user_email,
        )
        movements.append(mv)
        balance[batch.batch_id] = avail + mv.qty
        seq += 1

    # 8 adjustment movements
    for i in range(8):
        if len(movements) >= 100:
            break
        batch = batches[(i * 3 + 2) % len(batches)]
        avail = balance.get(batch.batch_id, Decimal("0"))
        delta = Decimal("-1") if (i % 2 == 0 and avail >= Decimal("2")) else Decimal("2")
        mv = Movement(
            movement_id=f"REQ::SEED-ADJ-{seq:03d}::L0::S0",
            timestamp=ts_str(10 - i, seq),
            batch_id=batch.batch_id,
            type="adjustment",
            qty=quantize_qty(delta),
            unit_price=batch.cost_price,
            user_email=user_email,
        )
        movements.append(mv)
        balance[batch.batch_id] = avail + mv.qty
        seq += 1

    # Sanity check: never negative
    totals = compute_batch_quantities(movements)
    negatives = {k: v for k, v in totals.items() if v < 0}
    if negatives:
        raise RuntimeError(f"Seed data produced negative stock: {negatives}")

    return suppliers, products, batches, movements


def seed_repository(repo: InventoryRepository, user_email: str = "dealer@local") -> dict[str, int]:
    suppliers, products, batches, movements = build_seed_data(user_email=user_email)
    added = {"suppliers": 0, "products": 0, "batches": 0, "movements": 0}

    existing_sup = {s.supplier_id for s in repo.list_suppliers()}
    for sup in suppliers:
        if sup.supplier_id not in existing_sup:
            repo.add_supplier(sup)
            added["suppliers"] += 1

    existing_sku = {p.sku for p in repo.list_products()}
    for prod in products:
        if prod.sku not in existing_sku:
            repo.add_product(prod)
            added["products"] += 1

    existing_bat = {b.batch_id for b in repo.list_batches()}
    new_batches = [b for b in batches if b.batch_id not in existing_bat]
    if new_batches:
        repo.append_batches(new_batches)
        added["batches"] = len(new_batches)

    existing_mov = {m.movement_id for m in repo.list_movements()}
    new_movements = [m for m in movements if m.movement_id not in existing_mov]
    if new_movements:
        repo.append_movements(new_movements)
        added["movements"] = len(new_movements)

    return added


DEFAULT_USERS: list[tuple[User, str]] = [
    (User(email="admin@local", name="admin", role="admin", active=True), "admin123"),
    (User(email="staff@local", name="staff", role="staff", active=True), "staff123"),
    (User(email="viewer@local", name="viewer", role="viewer", active=True), "viewer123"),
]


def seed_users(repo: InventoryRepository, password_store: PasswordStore | None = None) -> int:
    existing = {u.email.lower() for u in repo.list_users()}
    added = 0
    for user, default_password in DEFAULT_USERS:
        if user.email.lower() not in existing:
            repo.add_user(user)
            added += 1
        if password_store is not None:
            password_store.set_password(user.email, default_password, overwrite=False)
    return added


SAMPLE_EXPORTS: list[ExportRequest] = [
    ExportRequest(
        request_id="SEED-EXP-001",
        shipment_no="SHP-2026-001",
        ship_to_country="Nepal",
        customer_name="Himalaya Agri Traders Pvt Ltd",
        fx_rate_inr_per_usd=Decimal("84"),
        lines=[
            ExportLineRequest(sku="SEED-COT-01", qty=Decimal("6")),
            ExportLineRequest(sku="PEST-IMI-01", qty=Decimal("5")),
        ],
    ),
    ExportRequest(
        request_id="SEED-EXP-002",
        shipment_no="SHP-2026-002",
        ship_to_country="Kenya",
        customer_name="Rift Valley Farm Inputs Ltd",
        fx_rate_inr_per_usd=Decimal("84"),
        lines=[
            ExportLineRequest(sku="FERT-DAP-02", qty=Decimal("8")),
            ExportLineRequest(sku="PEST-GLY-03", qty=Decimal("4")),
        ],
    ),
    ExportRequest(
        request_id="SEED-EXP-003",
        shipment_no="SHP-2026-003",
        ship_to_country="UAE",
        customer_name="Al Barakah Greenhouse LLC",
        fx_rate_inr_per_usd=Decimal("84"),
        lines=[
            ExportLineRequest(sku="FERT-NUR-06", qty=Decimal("10")),
        ],
    ),
]


def seed_exports(repo: InventoryRepository, user_email: str = "admin@local") -> int:
    svc = InventoryService(repo, user_email=user_email)
    added = 0
    for req in SAMPLE_EXPORTS:
        try:
            res = svc.record_export(req, user_email=user_email)
            if not res.duplicate:
                added += len(res.exports)
        except ConflictError as exc:
            print(f"  [skip export {req.shipment_no}]: {exc}")
    return added


def main() -> int:
    try:
        settings = Settings.from_env()
        if settings.storage_backend == "excel":
            excel_path = settings.resolve_excel_file()
            setup_actions = setup_excel_workbook(settings, path=excel_path)
            repo: InventoryRepository = ExcelRepository(excel_path)
            target_label = f"Excel workbook ({excel_path})"
        else:
            setup_actions = setup_spreadsheet(settings)
            repo = GoogleSheetsRepository(settings)
            target_label = f"Google Spreadsheet ({settings.sheet_id})"
        added = seed_repository(repo, user_email=settings.default_user_email)
        pw_store = PasswordStore(settings.resolve_auth_file())
        added["users"] = seed_users(repo, pw_store)
        added["exports"] = seed_exports(repo, user_email="admin@local")
    except (RepositoryError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    print(f"{target_label} verified:")
    for action in setup_actions:
        print(f"  - {action}")
    print("\nSeed summary (new rows added):")
    for tab, count in added.items():
        print(f"  - {tab}: {count}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
