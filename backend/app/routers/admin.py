from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import require_role
from app.models.user import AuditLog, User, UserRole
from app.schemas.auth import AuditLogOut

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/audit-logs", response_model=list[AuditLogOut])
def get_audit_logs(
    current_user: User = Depends(require_role(UserRole.admin)),
    db: Session = Depends(get_db),
) -> list[AuditLogOut]:
    db.add(AuditLog(user_id=current_user.id, action="audit_logs_viewed", detail="Admin viewed audit logs"))
    db.commit()
    logs = db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(200)).all()
    return [AuditLogOut.model_validate(log) for log in logs]
