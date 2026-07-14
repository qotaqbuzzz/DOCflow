import uuid

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from src.api.deps import get_current_user
from src.models.database import get_db
from src.models.orm import User
from src.services.auth import (
    authenticate_user,
    create_access_token,
    serialize_auth_user,
    set_user_password,
)
from src.services.org_registration import register_organization
from src.services.tenant_access import assert_can_manage_users
from src.services.user_roles import can_manage_users

router = APIRouter(prefix="/api/v1/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str = Field(min_length=3)
    password: str = Field(min_length=1)


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: dict


class SetPasswordRequest(BaseModel):
    password: str = Field(min_length=6)


class RegisterRequest(BaseModel):
    bin: str = Field(min_length=12, max_length=12)
    organization_name: str = Field(min_length=2)
    industry: str | None = None
    admin_full_name: str = Field(min_length=2)
    admin_email: str = Field(min_length=3)
    password: str = Field(min_length=6)


@router.post("/login", response_model=LoginResponse)
def login(data: LoginRequest, db: Session = Depends(get_db)):
    user = authenticate_user(db, data.email, data.password)
    token = create_access_token(user)
    return LoginResponse(access_token=token, user=serialize_auth_user(db, user))


@router.post("/register", response_model=LoginResponse)
def register(data: RegisterRequest, db: Session = Depends(get_db)):
    user = register_organization(
        db,
        bin=data.bin,
        organization_name=data.organization_name,
        industry=data.industry,
        admin_full_name=data.admin_full_name,
        admin_email=data.admin_email,
        password=data.password,
    )
    token = create_access_token(user)
    return LoginResponse(access_token=token, user=serialize_auth_user(db, user))


@router.get("/me")
def auth_me(current_user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    return serialize_auth_user(db, current_user)


@router.post("/users/{user_id}/set-password")
def set_password_for_user(
    user_id: uuid.UUID,
    data: SetPasswordRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if not can_manage_users(current_user.role):
        raise HTTPException(403, "Недостаточно прав")
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(404, "User not found")
    set_user_password(db, user, data.password)
    db.commit()
    return {"ok": True, "user_id": str(user_id)}
