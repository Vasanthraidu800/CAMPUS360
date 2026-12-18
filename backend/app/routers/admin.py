from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.security import require_role
from app.models.user import AuditLog, User, UserRole
from app.schemas.auth import AuditLogOut

router = APIRouter(prefix="/api/admin", tags=["admin"])
management_router = APIRouter(prefix="/api/management", tags=["management"])


@router.get("/audit-logs", response_model=list[AuditLogOut])
def get_audit_logs(
    current_user: User = Depends(require_role(UserRole.admin)),
    db: Session = Depends(get_db),
) -> list[AuditLogOut]:
    db.add(AuditLog(user_id=current_user.id, action="audit_logs_viewed", detail="Admin viewed audit logs"))
    db.commit()
    logs = db.scalars(select(AuditLog).order_by(AuditLog.created_at.desc()).limit(200)).all()
    return [AuditLogOut.model_validate(log) for log in logs]


from sqlalchemy import func
from app.models.academics import AttendanceRecord, CampusEvent, Notice
from app.models.campus import Document, Office, Service
from app.schemas.auth import UserProfile


@router.get("/users", response_model=list[UserProfile])
def list_users(current_user: User = Depends(require_role(UserRole.admin)), db: Session = Depends(get_db)):
    return db.scalars(select(User).order_by(User.role, User.email)).all()


@router.get("/stats")
def admin_stats(current_user: User = Depends(require_role(UserRole.admin)), db: Session = Depends(get_db)):
    return _stats(db)


def _stats(db: Session) -> dict:
    def count(model, *where):
        stmt = select(func.count()).select_from(model)
        for w in where:
            stmt = stmt.where(w)
        return int(db.scalar(stmt) or 0)
    by_role = {r.value: count(User, User.role == r) for r in UserRole}
    att = db.scalars(select(AttendanceRecord)).all()
    per_student: dict[str, list[int]] = {}
    for rec in att:
        a, t = per_student.get(rec.student_id, [0, 0])
        per_student[rec.student_id] = [a + (1 if rec.present else 0), t + 1]
    low = sum(1 for a, t in per_student.values() if t and a * 100 < 75 * t)
    return {
        "users_by_role": by_role,
        "total_users": sum(by_role.values()),
        "notices": count(Notice),
        "emergency_notices": count(Notice, Notice.priority == "emergency"),
        "services": count(Service),
        "offices": count(Office),
        "documents": count(Document),
        "events": count(CampusEvent, CampusEvent.kind == "event"),
        "holidays": count(CampusEvent, CampusEvent.kind == "holiday"),
        "students_below_75": low,
        "audit_logs": count(AuditLog),
    }



@management_router.get("/stats")
def management_stats(current_user: User = Depends(require_role(UserRole.management, UserRole.admin)), db: Session = Depends(get_db)):
    return _stats(db)
