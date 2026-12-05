from fastapi import APIRouter, Depends, HTTPException, Request
from datetime import datetime, timedelta
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field
from pymongo.errors import PyMongoError
import bcrypt
from utils.auth import create_access_token, get_current_user, serialize_user, possible_ids, connect_assets
from pymongo.errors import ServerSelectionTimeoutError, AutoReconnect

router = APIRouter()

@router.post("/login")
async def login(request: Request):
    try:
        db = request.app.state.db
        data = await request.json()
        
        email = data.get("email")
        password = data.get("password")
        
        if not email or not password:
            raise HTTPException(status_code=400, detail="Email and password required")
        
        normalized_email = email.strip().lower()
        user_collection = db.users
        account_source = "users"
        user = await user_collection.find_one({"email": normalized_email})
        if not user:
            raise HTTPException(status_code=401, detail="Invalid credentials")
        
        # Check if locked
        lock_until = user.get("lockUntil")
        if lock_until:
            if isinstance(lock_until, str):
                try:
                    lock_until = datetime.fromisoformat(lock_until.replace("Z", "+00:00"))
                except ValueError:
                    pass
            if isinstance(lock_until, datetime):
                if lock_until.tzinfo is not None:
                    lock_until = lock_until.replace(tzinfo=None)
                if lock_until > datetime.utcnow():
                    raise HTTPException(status_code=423, detail="Account temporarily locked")
        
        if not user.get("isActive", True) or user.get("status", "active") != "active":
            raise HTTPException(status_code=403, detail="Account is deactivated")
        
        # Robust password type checks (handles both str and bytes)
        stored_password = user.get("password")
        if not stored_password:
            raise HTTPException(status_code=401, detail="Invalid credentials")
        if isinstance(stored_password, str):
            stored_password = stored_password.encode('utf-8')
        
        input_password = password
        if isinstance(input_password, str):
            input_password = input_password.encode('utf-8')
            
        if not bcrypt.checkpw(input_password, stored_password):
            # Increment login attempts
            attempts = user.get("loginAttempts", 0) + 1
            update = {"loginAttempts": attempts}
            if attempts >= 5:
                update["lockUntil"] = datetime.utcnow() + timedelta(hours=2)
            await user_collection.update_one({"_id": user["_id"]}, {"$set": update})
            
            # Create failed login notification
            await db.notifications.insert_one({
                "userId": str(user["_id"]),
                "type": "warning",
                "title": "Failed Login Attempt",
                "message": f"Failed login attempt detected at {datetime.utcnow().strftime('%Y-%m-%d %H:%M:%S')} UTC",
                "read": False,
                "createdAt": datetime.utcnow()
            })
            
            raise HTTPException(status_code=401, detail="Invalid credentials")
        
        # Reset login attempts
        await user_collection.update_one(
            {"_id": user["_id"]},
            {"$set": {"loginAttempts": 0, "lastLogin": datetime.utcnow()}, "$unset": {"lockUntil": ""}}
        )
        
        user_id = str(user["_id"])
        token = create_access_token(user_id, account_source)
        
        # Create login success notification
        await db.notifications.insert_one({
            "userId": user_id,
            "type": "info",
            "title": "New Login",
            "message": f"Successful login at {datetime.utcnow().strftime('%Y-%m-%d %H:%M:%S')} UTC",
            "read": False,
            "createdAt": datetime.utcnow()
        })
        
        return {
            "success": True,
            "message": "Login successful",
            "token": token,
            "user": serialize_user(user, account_source)
        }
    except HTTPException as he:
        raise he
    except (ServerSelectionTimeoutError, AutoReconnect) as e:
        # MongoDB being offline is an infrastructure problem, not an invalid
        # login. Return a concise actionable response instead of leaking the
        # full PyMongo topology traceback into the login form.
        raise HTTPException(
            status_code=503,
            detail="Authentication database is unavailable. Check MONGO_URL in backend/.env and restart the backend.",
        ) from e
    except Exception as e:
        raise HTTPException(status_code=500, detail="Unable to complete login. Please try again.") from e

@router.get("/me")
async def get_profile(user=Depends(get_current_user)):
    return {"user": user}


class RequestedAsset(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    category: Literal["repository", "website", "application", "api", "cloud", "network", "iot", "automotive"]
    name: str = Field(min_length=1, max_length=160)


class SecurityRequirements(BaseModel):
    model_config = ConfigDict(extra="forbid")
    assets: list[RequestedAsset] = Field(min_length=1, max_length=100)


@router.get("/security-requirements")
async def get_requirements(request: Request, user=Depends(get_current_user)):
    try:
        account = await request.app.state.db.users.find_one(
            {"_id": {"$in": possible_ids(user["id"])}}, {"securityRequirements.assets": 1}
        )
    except PyMongoError as exc:
        raise HTTPException(503, "Unable to load security requirements") from exc
    if account is None:
        raise HTTPException(404, "Account unavailable")
    return {"assets": account.get("securityRequirements", {}).get("assets", [])}


@router.put("/security-requirements")
async def save_requirements(payload: SecurityRequirements, request: Request, user=Depends(connect_assets)):
    assets = [asset.model_dump() for asset in payload.assets]
    if len({(item["category"], item["name"].casefold()) for item in assets}) != len(assets):
        raise HTTPException(422, "Each asset should appear only once")
    try:
        result = await request.app.state.db.users.update_one(
            {"_id": {"$in": possible_ids(user["id"])}},
            {"$set": {"securityRequirements": {"assets": assets, "updatedAt": datetime.utcnow()}}},
        )
    except PyMongoError as exc:
        raise HTTPException(503, "Unable to save security requirements") from exc
    if not result.matched_count:
        raise HTTPException(404, "Account unavailable")
    return {"user": {**user, "hasSecurityRequirements": True}}
