"""In-memory fake InventoryRepository for unit and API tests."""

from __future__ import annotations

from app.models import Batch, ExportRecord, Movement, Product, Supplier, User
from app.repository import DuplicateRecordError, RecordNotFoundError, RepositoryError


class FakeRepository:
    def __init__(self) -> None:
        self.products: list[Product] = []
        self.suppliers: list[Supplier] = []
        self.batches: list[Batch] = []
        self.movements: list[Movement] = []
        self.users: list[User] = []
        self.exports: list[ExportRecord] = []
        self.fail_next_append_movements: int = 0
        self.fail_next_append_exports: int = 0
        self.cache_invalidations: int = 0

    def list_products(self) -> list[Product]:
        return [p.model_copy() for p in self.products]

    def add_product(self, product: Product) -> Product:
        if any(p.sku == product.sku for p in self.products):
            raise DuplicateRecordError(f"Product SKU {product.sku!r} already exists")
        self.products.append(product.model_copy())
        return product.model_copy()

    def update_product(self, product: Product) -> Product:
        for i, existing in enumerate(self.products):
            if existing.sku == product.sku:
                self.products[i] = product.model_copy()
                return product.model_copy()
        raise RecordNotFoundError(f"Product SKU {product.sku!r} not found")

    def list_suppliers(self) -> list[Supplier]:
        return [s.model_copy() for s in self.suppliers]

    def add_supplier(self, supplier: Supplier) -> Supplier:
        if any(s.supplier_id == supplier.supplier_id for s in self.suppliers):
            raise DuplicateRecordError(
                f"Supplier ID {supplier.supplier_id!r} already exists"
            )
        self.suppliers.append(supplier.model_copy())
        return supplier.model_copy()

    def update_supplier(self, supplier: Supplier) -> Supplier:
        for i, existing in enumerate(self.suppliers):
            if existing.supplier_id == supplier.supplier_id:
                self.suppliers[i] = supplier.model_copy()
                return supplier.model_copy()
        raise RecordNotFoundError(f"Supplier ID {supplier.supplier_id!r} not found")

    def list_batches(self) -> list[Batch]:
        return [b.model_copy() for b in self.batches]

    def append_batches(self, batches: list[Batch]) -> None:
        self.batches.extend(b.model_copy() for b in batches)

    def list_movements(self) -> list[Movement]:
        return [m.model_copy() for m in self.movements]

    def append_movements(self, movements: list[Movement]) -> None:
        if self.fail_next_append_movements > 0:
            self.fail_next_append_movements -= 1
            raise RepositoryError("Simulated Google Sheets failure while appending movements")
        self.movements.extend(m.model_copy() for m in movements)

    def list_users(self) -> list[User]:
        return [u.model_copy() for u in self.users]

    def add_user(self, user: User) -> User:
        if any(u.email.lower() == user.email.lower() for u in self.users):
            raise DuplicateRecordError(f"User {user.email!r} already exists")
        self.users.append(user.model_copy())
        return user.model_copy()

    def update_user(self, user: User) -> User:
        for i, existing in enumerate(self.users):
            if existing.email.lower() == user.email.lower():
                self.users[i] = user.model_copy()
                return user.model_copy()
        raise RecordNotFoundError(f"User {user.email!r} not found")

    def list_exports(self) -> list[ExportRecord]:
        return [e.model_copy() for e in self.exports]

    def append_exports(self, exports: list[ExportRecord]) -> None:
        if self.fail_next_append_exports > 0:
            self.fail_next_append_exports -= 1
            raise RepositoryError("Simulated failure while appending exports")
        self.exports.extend(e.model_copy() for e in exports)

    def invalidate_cache(self) -> None:
        self.cache_invalidations += 1

    def health_check(self) -> tuple[bool, str | None]:
        return True, None
