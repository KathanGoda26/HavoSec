from fastapi import APIRouter, HTTPException, Request, Depends, BackgroundTasks
from datetime import datetime, timedelta
import asyncio
import logging
import smtplib
import ssl
from html import escape
from email.message import EmailMessage
from pymongo.errors import DuplicateKeyError
from urllib.parse import urlsplit
import secrets
import bcrypt
import hashlib
import os
from utils.auth import get_current_user
from utils.roles import UserRole

router = APIRouter()

# Token expiration times
PASSWORD_RESET_EXPIRY = timedelta(hours=1)
EMAIL_VERIFICATION_EXPIRY = timedelta(hours=24)

def generate_token():
    return secrets.token_urlsafe(32)

def token_hash(token: str):
    return hashlib.sha256(token.encode()).hexdigest()

async def find_user_by_email(db, email):
    user = await db.users.find_one({"email": email})
    return (user, "users") if user else (None, None)

def reset_mail_settings():
    origin = os.getenv("PASSWORD_RESET_FRONTEND_URL", "").rstrip("/")
    url = urlsplit(origin)
    secure_origin = url.scheme == "https" or (
        url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1", "::1"}
    )
    host = os.getenv("SMTP_HOST")
    sender = os.getenv("SMTP_FROM")
    username = os.getenv("SMTP_USERNAME")
    password = os.getenv("SMTP_PASSWORD")
    port = os.getenv("SMTP_PORT", "587")
    if (not secure_origin or not url.hostname or url.username or url.password
            or url.query or url.fragment or not host or not sender
            or not port.isascii() or not port.isdigit() or not 0 < int(port) <= 65535
            or bool(username) != bool(password)):
        raise HTTPException(status_code=503, detail="Password recovery email is unavailable")
    return origin, host, int(port), sender, username, password


def send_reset_email(settings, email, token):
    origin, host, port, sender, username, password = settings
    message = EmailMessage()
    message["From"] = sender
    message["To"] = email
    message["Subject"] = "Reset your HavoSec password"
    message.set_content(
        f"Use this link within one hour to reset your HavoSec password:\n\n"
        f"{origin}/auth/reset-password?token={token}\n\n"
        "If you did not request this change, you can ignore this email."
    )
    link = escape(f"{origin}/auth/reset-password?token={token}", quote=True)
    message.add_alternative(f"""<!doctype html>
<html lang="en"><body style="margin:0;background:#f3f4f8;color:#202334;font:16px/1.6 Arial,sans-serif;padding:24px">
<div style="max-width:480px;margin:auto;background:white;border:1px solid #dddfea;border-radius:14px;padding:32px">
<strong style="font-size:20px;color:#5038ab">HavoSec</strong>
<h1 style="font-size:26px;line-height:1.2">Reset your password</h1>
<p>We received a request to change your HavoSec password. Use the button below within one hour.</p>
<p><a href="{link}" style="display:inline-block;background:#5942ba;color:white;padding:12px 20px;border-radius:7px;text-decoration:none">Reset password</a></p>
<p>If the button does not open, copy this link into your browser:</p>
<p style="word-break:break-all"><a href="{link}">{link}</a></p>
<p style="border-top:1px solid #dddfea;padding-top:16px;color:#525765">If you did not request this change, you can ignore this email.</p>
</div></body></html>""", subtype="html")
    context = ssl.create_default_context()
    if port == 465:
        connection = smtplib.SMTP_SSL(host, port, timeout=15, context=context)
    else:
        connection = smtplib.SMTP(host, port, timeout=15)
    with connection:
        if port != 465:
            connection.starttls(context=context)
        if username:
            connection.login(username, password)
        connection.send_message(message)


async def deliver_password_reset(db, email, settings):
    user, source = await find_user_by_email(db, email)
    if not user:
        return
    now = datetime.utcnow()
    token = generate_token()
    record = {
        "_id": email, "email": email, "accountSource": source,
        "tokenHash": token_hash(token), "expiresAt": now + PASSWORD_RESET_EXPIRY,
        "createdAt": now,
    }
    await db.password_resets.delete_many({"email": email, "_id": {"$ne": email}})
    try:
        await db.password_resets.replace_one(
            {"_id": email, "createdAt": {"$lte": now - timedelta(minutes=1)}},
            record, upsert=True,
        )
    except DuplicateKeyError:
        # A recent request already owns the unique per-account record.
        return
    try:
        await asyncio.to_thread(send_reset_email, settings, user["email"], token)
    except (OSError, smtplib.SMTPException, ValueError):
        logging.getLogger(__name__).error("Password reset email delivery failed")
        await db.password_resets.delete_one({"_id": email, "tokenHash": record["tokenHash"]})


@router.post("/forgot-password")
async def forgot_password(request: Request, background_tasks: BackgroundTasks):
    data = await request.json()
    email = data.get("email")
    if not isinstance(email, str) or not email.strip():
        raise HTTPException(status_code=400, detail="Email is required")
    settings = reset_mail_settings()
    background_tasks.add_task(deliver_password_reset, request.app.state.db, email.strip().lower(), settings)
    return {"message": "If an account exists with this email, a reset link has been requested"}

@router.post("/verify-reset-token")
async def verify_reset_token(request: Request):
    """Verify if reset token is valid"""
    db = request.app.state.db
    data = await request.json()
    token = data.get("token")
    
    if not isinstance(token, str) or not token:
        raise HTTPException(status_code=400, detail="Token is required")
    
    reset_record = await db.password_resets.find_one({"tokenHash": token_hash(token)})
    
    if not reset_record:
        raise HTTPException(status_code=400, detail="Invalid or expired token")
    
    if reset_record["expiresAt"] < datetime.utcnow():
        await db.password_resets.delete_one({"tokenHash": token_hash(token)})
        raise HTTPException(status_code=400, detail="Token has expired")
    
    return {"valid": True}

@router.post("/reset-password")
async def reset_password(request: Request):
    """Reset password using token"""
    db = request.app.state.db
    data = await request.json()
    token = data.get("token")
    new_password = data.get("newPassword")
    
    if not isinstance(token, str) or not token or not new_password:
        raise HTTPException(status_code=400, detail="Token and new password are required")
    
    if not isinstance(new_password, str) or len(new_password.encode()) > 72:
        raise HTTPException(status_code=400, detail="Password must be at most 72 bytes")
    if len(new_password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")
    
    reset_record = await db.password_resets.find_one_and_delete({
        "tokenHash": token_hash(token), "expiresAt": {"$gt": datetime.utcnow()}
    })
    if not reset_record:
        raise HTTPException(status_code=400, detail="Invalid or expired token")
    # Hash new password
    hashed_password = bcrypt.hashpw(new_password.encode(), bcrypt.gensalt()).decode()
    
    # Update user password
    collection = db[reset_record.get("accountSource", "users")]
    result = await collection.update_one(
        {"email": reset_record["email"]},
        {"$set": {"password": hashed_password, "updatedAt": datetime.utcnow()}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    
    
    return {"message": "Password reset successful", "success": True}

@router.post("/send-verification")
async def send_verification_email(request: Request):
    """Send or resend email verification"""
    db = request.app.state.db
    data = await request.json()
    email = data.get("email", "").lower()
    
    if not email:
        raise HTTPException(status_code=400, detail="Email is required")
    
    user, account_source = await find_user_by_email(db, email)
    if not user:
        return {"message": "If an eligible account exists, a verification email has been sent"}
    
    if user.get("emailVerified"):
        return {"message": "If an eligible account exists, a verification email has been sent"}
    
    # Generate verification token
    verification_token = generate_token()
    expires_at = datetime.utcnow() + EMAIL_VERIFICATION_EXPIRY
    
    # Store token
    await db.email_verifications.delete_many({"email": email})
    await db.email_verifications.insert_one({
        "email": email,
        "tokenHash": token_hash(verification_token),
        "accountSource": account_source,
        "expiresAt": expires_at,
        "createdAt": datetime.utcnow()
    })
    
    verification_link = f"/auth/verify-email?token={verification_token}"
    
    response = {
        "message": "Verification email sent",
        "expiresIn": "24 hours"
    }
    if os.environ.get("AUTH_EXPOSE_TEST_TOKENS", "").lower() == "true":
        response["verificationLink"] = verification_link
    return response

@router.post("/verify-email")
async def verify_email(request: Request):
    """Verify email using token"""
    db = request.app.state.db
    data = await request.json()
    token = data.get("token")
    
    if not isinstance(token, str) or not token:
        raise HTTPException(status_code=400, detail="Token is required")
    
    verification_record = await db.email_verifications.find_one({"tokenHash": token_hash(token)})
    
    if not verification_record:
        raise HTTPException(status_code=400, detail="Invalid or expired verification link")
    
    if verification_record["expiresAt"] < datetime.utcnow():
        await db.email_verifications.delete_one({"_id": verification_record["_id"]})
        raise HTTPException(status_code=400, detail="Verification link has expired")
    
    # Update user as verified
    collection = db[verification_record.get("accountSource", "users")]
    result = await collection.update_one(
        {"email": verification_record["email"]},
        {"$set": {"emailVerified": True, "emailVerifiedAt": datetime.utcnow()}}
    )
    
    if result.modified_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    
    # Delete used token
    await db.email_verifications.delete_one({"_id": verification_record["_id"]})
    
    return {"message": "Email verified successfully", "success": True}

@router.get("/verification-status/{email}")
async def get_verification_status(email: str, request: Request, current_user=Depends(get_current_user)):
    """Check email verification status"""
    db = request.app.state.db
    requested_email = email.lower()
    if current_user["email"].lower() != requested_email:
        raise HTTPException(status_code=403, detail="Insufficient permissions")

    user, _ = await find_user_by_email(db, requested_email)
    
    if not user:
        raise HTTPException(status_code=404, detail="User not found")
    
    return {
        "email": requested_email,
        "verified": user.get("emailVerified", False),
        "verifiedAt": user.get("emailVerifiedAt")
    }
