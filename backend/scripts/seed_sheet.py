"""Idempotent script to seed Agronic Food-style organic product data into Excel or Google Sheets.

Catalog modeled on https://agronicfood.com/products/ (certified organic spices, herbs &
botanicals, pulses, grains/rice, cold-pressed oils, sweeteners & stabilizers):
  - 10 Suppliers (organic farms, FPOs & processors across India)
  - 25 Products across categories: spices, herbs, pulses, grains, oils, other
  - 35 Batches (mix of expired, expiring <= 90 days, OK, and no-expiry)
  - 100 Movements spanning 2025 and 2026 (purchases, sales, adjustments; never negative)
  - 3 Default Users (admin, staff, viewer) when missing
  - 4 Sample Export Shipments in USD (USA, Germany, UAE, United Kingdom)

Writes strictly through InventoryRepository (RAW values; never writes to Stock).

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
from app.config import Settings, today_ist  # noqa: E402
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
    Supplier(supplier_id="SUP-001", name="Marwar Organic Growers FPO", phone="9829011001", gstin="08AAACM1234A1Z1", licence_no="RJ-ORG-1001"),
    Supplier(supplier_id="SUP-002", name="Unjha Spice Cooperative", phone="9825011002", gstin="24AAACU2345B1Z2", licence_no="GJ-SPC-2002"),
    Supplier(supplier_id="SUP-003", name="Thar Desert Herbs Pvt Ltd", phone="9829011003", gstin="08AAACT3456C1Z3", licence_no="RJ-HRB-3003"),
    Supplier(supplier_id="SUP-004", name="Idukki Hill Spices Estate", phone="9847011004", gstin="32AAACI4567D1Z4", licence_no="KL-SPC-4004"),
    Supplier(supplier_id="SUP-005", name="Malwa Organic Pulses Mill", phone="9826011005", gstin="23AAACM5678E1Z5", licence_no="MP-PLS-5005"),
    Supplier(supplier_id="SUP-006", name="Mahuva Dehydrates Pvt Ltd", phone="9825011006", gstin="24AAACM6789F1Z6", licence_no="GJ-DHY-6006"),
    Supplier(supplier_id="SUP-007", name="Karnal Heritage Grains", phone="9812011007", gstin="06AAACK7890G1Z7", licence_no="HR-GRN-7007"),
    Supplier(supplier_id="SUP-008", name="Nilgiri Botanical Extracts", phone="9842011008", gstin="33AAACN8901H1Z8", licence_no="TN-HRB-8008"),
    Supplier(supplier_id="SUP-009", name="Saurashtra Cold-Press Oils", phone="9825011009", gstin="24AAACS9012J1Z9", licence_no="GJ-OIL-9009"),
    Supplier(supplier_id="SUP-010", name="Jodhpur Agro Stabilizers", phone="9829011010", gstin="08AAACJ0123K1Z0", licence_no="RJ-IND-1010"),
]

SAMPLE_PRODUCTS: list[Product] = [
    # Spices (8)
    Product(sku="SPIC-TUR-01", name="Organic Turmeric Powder", category="spices", unit="bag", pack_size="25kg", hsn_code="0910", gst_rate=Decimal("5"), selling_price=Decimal("4620"), reorder_level=Decimal("15")),
    Product(sku="SPIC-CUM-02", name="Organic Cumin Seeds (Jeera)", category="spices", unit="bag", pack_size="25kg", hsn_code="0909", gst_rate=Decimal("5"), selling_price=Decimal("8820"), reorder_level=Decimal("12")),
    Product(sku="SPIC-COR-03", name="Organic Coriander Seeds", category="spices", unit="bag", pack_size="25kg", hsn_code="0909", gst_rate=Decimal("5"), selling_price=Decimal("3360"), reorder_level=Decimal("15")),
    Product(sku="SPIC-BLK-04", name="Organic Black Pepper Whole", category="spices", unit="bag", pack_size="20kg", hsn_code="0904", gst_rate=Decimal("5"), selling_price=Decimal("12600"), reorder_level=Decimal("8")),
    Product(sku="SPIC-GIN-05", name="Organic Ginger Powder", category="spices", unit="bag", pack_size="20kg", hsn_code="0910", gst_rate=Decimal("5"), selling_price=Decimal("5880"), reorder_level=Decimal("10")),
    Product(sku="SPIC-GAR-06", name="Dehydrated Garlic Flakes", category="spices", unit="carton", pack_size="20kg", hsn_code="0712", gst_rate=Decimal("5"), selling_price=Decimal("3780"), reorder_level=Decimal("12")),
    Product(sku="SPIC-ONI-07", name="Dehydrated Onion Powder", category="spices", unit="carton", pack_size="20kg", hsn_code="0712", gst_rate=Decimal("5"), selling_price=Decimal("3150"), reorder_level=Decimal("14")),
    Product(sku="SPIC-FEN-08", name="Organic Fenugreek Seeds", category="spices", unit="bag", pack_size="25kg", hsn_code="0910", gst_rate=Decimal("5"), selling_price=Decimal("2520"), reorder_level=Decimal("15")),
    # Herbs & Botanicals (7)
    Product(sku="HERB-MOR-01", name="Organic Moringa Leaf Powder", category="herbs", unit="drum", pack_size="20kg", hsn_code="1211", gst_rate=Decimal("5"), selling_price=Decimal("5460"), reorder_level=Decimal("12")),
    Product(sku="HERB-PSY-02", name="Organic Psyllium Husk 99%", category="herbs", unit="bag", pack_size="25kg", hsn_code="1211", gst_rate=Decimal("5"), selling_price=Decimal("11340"), reorder_level=Decimal("10")),
    Product(sku="HERB-ASH-03", name="Organic Ashwagandha Root Powder", category="herbs", unit="drum", pack_size="20kg", hsn_code="1211", gst_rate=Decimal("5"), selling_price=Decimal("7140"), reorder_level=Decimal("10")),
    Product(sku="HERB-TUL-04", name="Organic Tulsi (Holy Basil) TBC", category="herbs", unit="bag", pack_size="10kg", hsn_code="1211", gst_rate=Decimal("5"), selling_price=Decimal("3360"), reorder_level=Decimal("12")),
    Product(sku="HERB-NEE-05", name="Organic Neem Leaf Powder", category="herbs", unit="bag", pack_size="20kg", hsn_code="1211", gst_rate=Decimal("5"), selling_price=Decimal("2688"), reorder_level=Decimal("12")),
    Product(sku="HERB-SHA-06", name="Organic Shatavari Root Powder", category="herbs", unit="drum", pack_size="15kg", hsn_code="1211", gst_rate=Decimal("5"), selling_price=Decimal("6300"), reorder_level=Decimal("8")),
    Product(sku="HERB-HIB-07", name="Organic Hibiscus Flower Powder", category="herbs", unit="bag", pack_size="15kg", hsn_code="1211", gst_rate=Decimal("5"), selling_price=Decimal("4200"), reorder_level=Decimal("10")),
    # Pulses, Lentils & Beans (3)
    Product(sku="PULS-MNG-01", name="Organic Moong Dal (Green Gram)", category="pulses", unit="bag", pack_size="50kg", hsn_code="0713", gst_rate=Decimal("0"), selling_price=Decimal("5880"), reorder_level=Decimal("10")),
    Product(sku="PULS-CHK-02", name="Organic Chickpeas (Kabuli Chana)", category="pulses", unit="bag", pack_size="50kg", hsn_code="0713", gst_rate=Decimal("0"), selling_price=Decimal("6720"), reorder_level=Decimal("10")),
    Product(sku="PULS-RED-03", name="Organic Red Lentils (Masoor)", category="pulses", unit="bag", pack_size="50kg", hsn_code="0713", gst_rate=Decimal("0"), selling_price=Decimal("5040"), reorder_level=Decimal("12")),
    # Grains, Rice & Flours (3)
    Product(sku="GRN-BAS-01", name="Organic Basmati Rice 1121", category="grains", unit="bag", pack_size="25kg", hsn_code="1006", gst_rate=Decimal("0"), selling_price=Decimal("3570"), reorder_level=Decimal("20")),
    Product(sku="GRN-BAJ-02", name="Organic Pearl Millet (Bajra) Flour", category="grains", unit="bag", pack_size="25kg", hsn_code="1102", gst_rate=Decimal("5"), selling_price=Decimal("1680"), reorder_level=Decimal("15")),
    Product(sku="GRN-RAG-03", name="Organic Finger Millet (Ragi) Flour", category="grains", unit="bag", pack_size="25kg", hsn_code="1102", gst_rate=Decimal("5"), selling_price=Decimal("2100"), reorder_level=Decimal("12")),
    # Cold-Pressed Oils (2)
    Product(sku="OIL-MUS-01", name="Cold-Pressed Mustard Oil", category="oils", unit="tin", pack_size="15L", hsn_code="1514", gst_rate=Decimal("5"), selling_price=Decimal("3192"), reorder_level=Decimal("12")),
    Product(sku="OIL-SES-02", name="Cold-Pressed Sesame Oil", category="oils", unit="tin", pack_size="15L", hsn_code="1515", gst_rate=Decimal("5"), selling_price=Decimal("4872"), reorder_level=Decimal("10")),
    # Sweeteners & Stabilizers / Other (2)
    Product(sku="OTH-JAG-01", name="Organic Jaggery Powder", category="other", unit="bag", pack_size="25kg", hsn_code="1701", gst_rate=Decimal("5"), selling_price=Decimal("2352"), reorder_level=Decimal("15")),
    Product(sku="OTH-GUA-02", name="Organic Guar Gum Powder (E412)", category="other", unit="bag", pack_size="25kg", hsn_code="1302", gst_rate=Decimal("12"), selling_price=Decimal("5292"), reorder_level=Decimal("12")),
]


def build_seed_data(
    ref_date: date | None = None,
    user_email: str = "admin@local",
) -> tuple[list[Supplier], list[Product], list[Batch], list[Movement]]:
    """Build deterministic Agronic Food seed dataset with exactly 100 Movement records."""
    today = ref_date or today_ist()
    rng = random.Random(20261228)

    suppliers = list(SAMPLE_SUPPLIERS)
    products = list(SAMPLE_PRODUCTS)
    product_map = {p.sku: p for p in products}

    supplier_ids_by_cat = {
        "spices": ["SUP-001", "SUP-002", "SUP-004", "SUP-006"],
        "herbs": ["SUP-001", "SUP-003", "SUP-008"],
        "pulses": ["SUP-005", "SUP-001"],
        "grains": ["SUP-007", "SUP-005"],
        "oils": ["SUP-009", "SUP-001"],
        "other": ["SUP-010", "SUP-001"],
    }
    expiry_cycle: list[int | None] = [
        -40, -10, 22, 48, 76, 175, 290, 420, None, 240,
    ]

    batch_specs: list[tuple[str, str, str, int, int | None, Decimal]] = []
    for idx, prod in enumerate(products):
        sup_choices = supplier_ids_by_cat[prod.category]
        sup_id = sup_choices[idx % len(sup_choices)]
        cost = quantize_price(prod.selling_price * Decimal("0.74"))
        exp_offset: int | None
        if prod.sku in ("OTH-GUA-02", "SPIC-BLK-04", "PULS-CHK-02"):
            exp_offset = None  # bulk dry commodities with long/no fixed expiry
        else:
            exp_offset = expiry_cycle[idx % len(expiry_cycle)]
        batch_specs.append((prod.sku, f"AF-{2601 + idx}", sup_id, 180 + (idx % 6) * 20, exp_offset, cost))

    # 10 additional batches on top-moving SKUs to showcase FEFO splits
    extra_skus = [
        ("SPIC-TUR-01", 210),
        ("SPIC-CUM-02", 265),
        ("SPIC-GAR-06", 62),
        ("HERB-MOR-01", 310),
        ("HERB-PSY-02", None),
        ("HERB-ASH-03", 58),
        ("PULS-MNG-01", 340),
        ("GRN-BAS-01", 390),
        ("OIL-SES-02", 255),
        ("OTH-JAG-01", 72),
    ]
    for eidx, (sku, exp_offset) in enumerate(extra_skus):
        prod = product_map[sku]
        sup_choices = supplier_ids_by_cat[prod.category]
        sup_id = sup_choices[(eidx + 1) % len(sup_choices)]
        cost = quantize_price(prod.selling_price * Decimal("0.76"))
        batch_specs.append((sku, f"AF-{2651 + eidx}", sup_id, 55 + eidx * 8, exp_offset, cost))

    batches: list[Batch] = []
    for idx, (sku, batch_no, sup_id, mfg_days_ago, exp_offset, cost) in enumerate(batch_specs, start=1):
        mfg = today - timedelta(days=mfg_days_ago)
        expiry = None if exp_offset is None else today + timedelta(days=exp_offset)
        if expiry is not None and expiry < mfg:
            mfg = expiry - timedelta(days=180)
        batches.append(
            Batch(
                batch_id=f"BAT::AF-{idx:03d}::L0",
                sku=sku,
                batch_no=batch_no,
                mfg_date=mfg,
                expiry_date=expiry,
                supplier_id=sup_id,
                cost_price=cost,
            )
        )

    # Spread timestamps across 2025 & 2026 so Yearly & Monthly Analytics filters show rich data.
    # Total = 35 initial purchases + 15 restocks + 42 sales + 8 adjustments = 100 movements.
    date_buckets = [
        date(today.year - 1, 11, 12),
        date(today.year - 1, 12, 18),
        date(today.year, 9, 10),
        date(today.year, 10, 14),
        date(today.year, 11, 11),
        date(today.year, 12, min(today.day, 22)),
    ]

    def ts_str(seq: int, prefer_recent: bool = False) -> str:
        base_pool = date_buckets[2:] if prefer_recent else date_buckets
        base_d = base_pool[seq % len(base_pool)]
        day_offset = (seq * 3) % 10
        d = min(today, base_d + timedelta(days=day_offset - 4))
        hour = 9 + (seq % 9)
        minute = (seq * 7) % 60
        return f"{d.isoformat()}T{hour:02d}:{minute:02d}:00+05:30"

    movements: list[Movement] = []
    balance: dict[str, Decimal] = {}
    seq = 1

    # 35 initial purchases
    for idx, batch in enumerate(batches):
        base_qty = Decimal(str(rng.choice([25, 30, 40, 50, 60])))
        if batch.expiry_date is not None and batch.expiry_date < today:
            base_qty = Decimal(str(rng.choice([4, 6, 8])))
        mv = Movement(
            movement_id=f"REQ::AF-PUR-{seq:03d}::L0::S0",
            timestamp=ts_str(idx, prefer_recent=False),
            batch_id=batch.batch_id,
            type="purchase",
            qty=quantize_qty(base_qty),
            unit_price=batch.cost_price,
            user_email=user_email,
        )
        movements.append(mv)
        balance[batch.batch_id] = mv.qty
        seq += 1

    # 15 restock purchases
    for i in range(15):
        batch = batches[i % len(batches)]
        if batch.expiry_date is not None and batch.expiry_date < today:
            batch = batches[(i + 6) % len(batches)]
        add_qty = Decimal(str(rng.choice([12, 16, 20, 25])))
        mv = Movement(
            movement_id=f"REQ::AF-PUR-{seq:03d}::L0::S0",
            timestamp=ts_str(seq, prefer_recent=True),
            batch_id=batch.batch_id,
            type="purchase",
            qty=quantize_qty(add_qty),
            unit_price=batch.cost_price,
            user_email=user_email,
        )
        movements.append(mv)
        balance[batch.batch_id] = balance.get(batch.batch_id, Decimal("0")) + mv.qty
        seq += 1

    # 42 sales (non-expired only, never negative)
    sellable_batches = [
        b for b in batches if b.expiry_date is None or b.expiry_date >= today
    ]
    for i in range(42):
        candidates = [
            b for b in sellable_batches if balance.get(b.batch_id, Decimal("0")) >= Decimal("4")
        ]
        if not candidates:
            break
        batch = candidates[i % len(candidates)]
        avail = balance[batch.batch_id]
        sell_qty = min(avail - Decimal("1"), Decimal(str(rng.choice([2, 3, 5, 6, 8]))))
        if sell_qty <= 0:
            sell_qty = Decimal("1")
        mv = Movement(
            movement_id=f"REQ::AF-SAL-{seq:03d}::L0::S0",
            timestamp=ts_str(i + 2, prefer_recent=False),
            batch_id=batch.batch_id,
            type="sale",
            qty=quantize_qty(-sell_qty),
            unit_price=quantize_price(product_map[batch.sku].selling_price),
            user_email=user_email,
        )
        movements.append(mv)
        balance[batch.batch_id] = avail + mv.qty
        seq += 1

    # 8 adjustments
    for i in range(8):
        if len(movements) >= 100:
            break
        batch = batches[(i * 3 + 2) % len(batches)]
        avail = balance.get(batch.batch_id, Decimal("0"))
        delta = Decimal("-1") if (i % 2 == 0 and avail >= Decimal("2")) else Decimal("2")
        mv = Movement(
            movement_id=f"REQ::AF-ADJ-{seq:03d}::L0::S0",
            timestamp=ts_str(seq, prefer_recent=True),
            batch_id=batch.batch_id,
            type="adjustment",
            qty=quantize_qty(delta),
            unit_price=batch.cost_price,
            user_email=user_email,
        )
        movements.append(mv)
        balance[batch.batch_id] = avail + mv.qty
        seq += 1

    totals = compute_batch_quantities(movements)
    negatives = {k: v for k, v in totals.items() if v < 0}
    if negatives:
        raise RuntimeError(f"Seed data produced negative stock: {negatives}")

    return suppliers, products, batches, movements


def seed_repository(repo: InventoryRepository, user_email: str = "admin@local") -> dict[str, int]:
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


SAMPLE_EXPORTS: list[tuple[str, ExportRequest]] = [
    (
        "2026-10-18T11:20:00+05:30",
        ExportRequest(
            request_id="AF-EXP-001",
            shipment_no="SHP-2026-001",
            ship_to_country="USA",
            customer_name="Pacific Botanicals Inc",
            fx_rate_inr_per_usd=Decimal("84"),
            lines=[
                ExportLineRequest(sku="SPIC-TUR-01", qty=Decimal("6")),
                ExportLineRequest(sku="HERB-MOR-01", qty=Decimal("5")),
            ],
        ),
    ),
    (
        "2026-11-14T15:05:00+05:30",
        ExportRequest(
            request_id="AF-EXP-002",
            shipment_no="SHP-2026-002",
            ship_to_country="Germany",
            customer_name="BioZutat GmbH",
            fx_rate_inr_per_usd=Decimal("84"),
            lines=[
                ExportLineRequest(sku="HERB-PSY-02", qty=Decimal("4")),
                ExportLineRequest(sku="SPIC-CUM-02", qty=Decimal("5")),
            ],
        ),
    ),
    (
        "2026-12-08T10:40:00+05:30",
        ExportRequest(
            request_id="AF-EXP-003",
            shipment_no="SHP-2026-003",
            ship_to_country="UAE",
            customer_name="Al Barakah Organic Trading LLC",
            fx_rate_inr_per_usd=Decimal("84"),
            lines=[
                ExportLineRequest(sku="GRN-BAS-01", qty=Decimal("8")),
                ExportLineRequest(sku="SPIC-GAR-06", qty=Decimal("5")),
            ],
        ),
    ),
    (
        "2026-12-21T16:15:00+05:30",
        ExportRequest(
            request_id="AF-EXP-004",
            shipment_no="SHP-2026-004",
            ship_to_country="United Kingdom",
            customer_name="Cotswold Natural Foods Ltd",
            fx_rate_inr_per_usd=Decimal("84"),
            lines=[
                ExportLineRequest(sku="HERB-ASH-03", qty=Decimal("4")),
                ExportLineRequest(sku="OTH-GUA-02", qty=Decimal("6")),
            ],
        ),
    ),
]


def seed_exports(repo: InventoryRepository, user_email: str = "admin@local") -> int:
    added = 0
    for ts, req in SAMPLE_EXPORTS:
        svc = InventoryService(
            repo,
            user_email=user_email,
            now_provider=lambda _ts=ts: _ts,
        )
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
        added = seed_repository(repo, user_email="admin@local")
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
