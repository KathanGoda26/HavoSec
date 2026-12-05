"""Central role definitions and compatibility aliases."""
from enum import Enum

class UserRole(str, Enum):
    ADMIN = "admin"
    SECURITY_ANALYST = "security_analyst"
    VIEWER = "viewer"

ROLE_ALIASES = {"user": "viewer", "client": "viewer"}
ROLE_PERMISSIONS = {
    "admin": ["dashboard:read", "security:write", "settings:write", "users:manage"],
    "security_analyst": ["dashboard:read", "assets:connect", "customer_records:write"],
    "viewer": ["dashboard:read"],
}

def normalize_role(value) -> str:
    raw = value.value if isinstance(value, UserRole) else str(value or "user")
    role = ROLE_ALIASES.get(raw.strip().lower().replace(" ", "_"), raw.strip().lower().replace(" ", "_"))
    return role if role in ROLE_PERMISSIONS else "viewer"

def permissions_for(value):
    return list(ROLE_PERMISSIONS[normalize_role(value)])
