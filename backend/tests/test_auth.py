from datetime import datetime, timedelta, timezone
from jose import jwt
from utils.auth import ALGORITHM, JWT_SECRET, create_access_token, decode_access_token, organization_scope
from utils.roles import UserRole, normalize_role, permissions_for
import asyncio
import inspect
import pytest
from fastapi import HTTPException
from routes.assets import create_asset, link_github_repository, archive_asset
from routes.github_integrations import connect_github, authorize_repository
from routes.projects import create_project


@pytest.mark.parametrize("endpoint", [
    create_asset, link_github_repository, connect_github, authorize_repository, archive_asset, create_project,
])
def test_connection_routes_allow_analysts_and_deny_viewers(endpoint):
    guard = inspect.signature(endpoint).parameters["user"].default.dependency
    analyst = {"role": "security_analyst"}
    assert asyncio.run(guard(user=analyst)) == analyst
    with pytest.raises(HTTPException) as error:
        asyncio.run(guard(user={"role": "viewer"}))
    assert error.value.status_code == 403


def test_analyst_cannot_use_administrator_guard():
    from routes.projects import manage_projects
    with pytest.raises(HTTPException) as error:
        asyncio.run(manage_projects(user={"role": "security_analyst"}))
    assert error.value.status_code == 403

def test_role_aliases_do_not_elevate_users():
    assert normalize_role("viewer") == "viewer"
    assert normalize_role("super_admin") == "viewer"
    assert normalize_role("unknown") == "viewer"
    assert normalize_role("user") == "viewer"
    assert permissions_for("security_analyst") == ["dashboard:read", "assets:connect", "customer_records:write"]
    assert "platform:manage" not in permissions_for("user")

def test_access_token_has_identity_and_expiration():
    payload = decode_access_token(create_access_token("abc", "users"))
    assert payload["sub"] == "abc"
    assert payload["source"] == "users"
    assert payload["exp"] > payload["iat"]

def test_expired_access_token_is_rejected():
    token = jwt.encode({"sub": "abc", "type": "access", "exp": datetime.now(timezone.utc) - timedelta(seconds=1)}, JWT_SECRET, algorithm=ALGORITHM)
    try:
        decode_access_token(token)
        assert False, "expired token was accepted"
    except Exception as error:
        assert getattr(error, "status_code", None) == 401

def test_organization_scope():
    assert organization_scope({"role": "superadmin"}) == {"organizationId": "__unassigned__"}
    assert organization_scope({"role": "admin", "organizationId": "org-1"}) == {"organizationId": "org-1"}
