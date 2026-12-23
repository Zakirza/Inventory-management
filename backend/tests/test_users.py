"""Tests for admin user management, permissions, deactivation, and password changes."""

from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from app.auth import PasswordStore
from app.config import Settings
from app.main import create_app
from app.models import User
from app.service import InventoryService
from tests.fake_repository import FakeRepository


def _setup_client(tmp_path: Path) -> TestClient:
    repo = FakeRepository()
    repo.add_user(User(email="admin@local", name="admin", role="admin", active=True))
    repo.add_user(User(email="staff@local", name="staff", role="staff", active=True))
    pw = PasswordStore(tmp_path / "auth.json")
    pw.set_password("admin@local", "admin123")
    pw.set_password("staff@local", "staff123")
    settings = Settings(
        google_key_file="",
        sheet_id="",
        storage_backend="excel",
        auth_enabled=True,
        auth_secret="user-mgmt-secret",
    )
    app = create_app(
        service=InventoryService(repo),
        settings=settings,
        password_store=pw,
    )
    return TestClient(app)


def test_admin_user_management_permissions_and_self_guard(tmp_path: Path) -> None:
    client = _setup_client(tmp_path)

    # Staff cannot list or create users
    assert (
        client.post(
            "/api/auth/login", json={"username": "staff", "password": "staff123"}
        ).status_code
        == 200
    )
    assert client.get("/api/users").status_code == 403
    assert (
        client.post(
            "/api/users",
            json={
                "name": "hacker",
                "email": "hacker@local",
                "role": "admin",
                "password": "pass1234",
            },
        ).status_code
        == 403
    )

    # Staff can change own password
    assert (
        client.post(
            "/api/auth/change-password",
            json={"current_password": "wrong", "new_password": "newpass"},
        ).status_code
        == 400
    )
    assert (
        client.post(
            "/api/auth/change-password",
            json={"current_password": "staff123", "new_password": "staff456"},
        ).status_code
        == 200
    )

    # Admin login
    client.post("/api/auth/logout")
    assert (
        client.post(
            "/api/auth/login", json={"username": "admin", "password": "admin123"}
        ).status_code
        == 200
    )

    # List users
    r = client.get("/api/users")
    assert r.status_code == 200
    assert len(r.json()) == 2

    # Self-lockout guard: cannot deactivate or demote self
    assert (
        client.put("/api/users/admin@local", json={"active": False}).status_code == 400
    )
    assert (
        client.put("/api/users/admin@local", json={"role": "viewer"}).status_code == 400
    )

    # Create new user
    r = client.post(
        "/api/users",
        json={
            "name": "ravi",
            "email": "ravi@local",
            "role": "viewer",
            "password": "ravi1234",
        },
    )
    assert r.status_code == 201
    assert r.json()["email"] == "ravi@local"

    # Duplicate email or username rejected
    assert (
        client.post(
            "/api/users",
            json={
                "name": "ravi2",
                "email": "ravi@local",
                "role": "staff",
                "password": "pass1234",
            },
        ).status_code
        == 409
    )

    # Admin promotes ravi to staff
    r = client.put("/api/users/ravi@local", json={"role": "staff"})
    assert r.status_code == 200
    assert r.json()["role"] == "staff"

    # Admin resets ravi's password
    assert (
        client.post(
            "/api/users/ravi@local/reset-password", json={"new_password": "reset999"}
        ).status_code
        == 200
    )

    # Verify ravi logs in with reset password & sees promoted role
    client.post("/api/auth/logout")
    r = client.post("/api/auth/login", json={"username": "ravi", "password": "reset999"})
    assert r.status_code == 200
    assert r.json()["role"] == "staff"

    # Admin deactivates ravi -> ravi's next request fails immediately with 401
    client.post("/api/auth/logout")
    client.post("/api/auth/login", json={"username": "admin", "password": "admin123"})
    assert (
        client.put("/api/users/ravi@local", json={"active": False}).status_code == 200
    )
    client.post("/api/auth/logout")
    assert (
        client.post(
            "/api/auth/login", json={"username": "ravi", "password": "reset999"}
        ).status_code
        == 401
    )
