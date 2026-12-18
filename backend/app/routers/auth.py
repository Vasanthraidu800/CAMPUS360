from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.db import get_db
from app.core.rate_limit import limiter
from app.core.security import create_access_token, get_current_user, verify_password
from app.models.user import AuditLog, User
from app.schemas.auth import LoginRequest, LoginResponse, UserProfile
from app.services.academics import resolve_student_section

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _to_user_profile(user: User) -> UserProfile:
    profile = UserProfile.model_validate(user)
    profile.full_section = resolve_student_section(user)
    return profile


def _login_limit() -> str:
    return settings.login_rate_limit


@router.post("/login", response_model=LoginResponse)
@limiter.limit(_login_limit)
def login(request: Request, payload: LoginRequest, db: Session = Depends(get_db)) -> LoginResponse:
    user = db.scalar(select(User).where(User.email == payload.email.lower()))
    if user is None or not user.is_active or not verify_password(payload.password, user.password_hash):
        db.add(
            AuditLog(
                user_id=user.id if user else None,
                action="login_failure",
                detail=f"Failed login attempt for {payload.email.lower()}",
            )
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    token = create_access_token(user.id, user.role)
    db.add(AuditLog(user_id=user.id, action="login_success", detail=f"Role {user.role.value}"))
    db.commit()
    return LoginResponse(access_token=token, user=_to_user_profile(user))


@router.get("/me", response_model=UserProfile)
def me(current_user: User = Depends(get_current_user)) -> UserProfile:
    return _to_user_profile(current_user)
