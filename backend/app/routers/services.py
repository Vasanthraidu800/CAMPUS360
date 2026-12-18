from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.orm import Session, joinedload

from app.core.db import get_db
from app.core.security import get_current_user, require_role
from app.models.campus import Office, Service
from app.models.user import AuditLog, User, UserRole
from app.schemas.campus import (
    OfficeCreate,
    OfficeOut,
    OfficeUpdate,
    ServiceCreate,
    ServiceDetailOut,
    ServiceListOut,
    ServiceUpdate,
)

router = APIRouter(tags=["services"])


def _to_service_detail(svc: Service) -> ServiceDetailOut:
    return ServiceDetailOut(
        id=svc.id,
        name=svc.name,
        description=svc.description,
        category=svc.category,
        fee=svc.fee,
        processing_time=svc.processing_time,
        office_id=svc.office_id,
        required_documents=svc.required_documents,
        procedure_steps=svc.procedure_steps,
        office=OfficeOut.model_validate(svc.office),
        navigate_to=svc.office_id,
    )


def _to_service_list(svc: Service) -> ServiceListOut:
    return ServiceListOut(
        id=svc.id,
        name=svc.name,
        description=svc.description,
        category=svc.category,
        fee=svc.fee,
        processing_time=svc.processing_time,
        office_id=svc.office_id,
        required_documents=list(svc.required_documents or []),
        procedure_steps=list(svc.procedure_steps or []),
        office=OfficeOut.model_validate(svc.office) if svc.office else None,
        navigate_to=svc.office_id,
    )


def _matches_query(svc: Service, needle: str) -> bool:
    fields = [
        svc.name,
        svc.description,
        svc.category,
        svc.fee,
        svc.processing_time,
        *(svc.required_documents or []),
        *(svc.procedure_steps or []),
    ]
    if svc.office is not None:
        fields.extend(
            [
                svc.office.name,
                svc.office.building,
                svc.office.floor,
                svc.office.room,
                svc.office.contact_name,
            ]
        )
    return any(needle in (f or "").lower() for f in fields)


@router.get("/api/services", response_model=list[ServiceListOut])
def list_services(
    q: str | None = Query(default=None),
    category: str | None = Query(default=None),
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ServiceListOut]:
    stmt = select(Service).options(joinedload(Service.office)).order_by(Service.name)
    if category and category.strip():
        stmt = stmt.where(Service.category.ilike(category.strip()))
    services = db.scalars(stmt).all()
    if q and q.strip():
        needle = q.strip().lower()
        services = [s for s in services if _matches_query(s, needle)]
    return [_to_service_list(s) for s in services]


@router.get("/api/services/{service_id}", response_model=ServiceDetailOut)
def get_service(
    service_id: str,
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ServiceDetailOut:
    svc = db.get(Service, service_id)
    if svc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found")
    return _to_service_detail(svc)


@router.post("/api/services", response_model=ServiceDetailOut, status_code=status.HTTP_201_CREATED)
def create_service(
    payload: ServiceCreate,
    current_user: User = Depends(require_role(UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> ServiceDetailOut:
    if db.get(Service, payload.id) is not None:
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Service id already exists")
    if db.get(Office, payload.office_id) is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid office_id")

    svc = Service(**payload.model_dump())
    db.add(svc)
    db.add(AuditLog(user_id=current_user.id, action="service_created", detail=f"Service {svc.id}"))
    db.commit()
    db.refresh(svc)
    return _to_service_detail(svc)


@router.put("/api/services/{service_id}", response_model=ServiceDetailOut)
def update_service(
    service_id: str,
    payload: ServiceUpdate,
    current_user: User = Depends(require_role(UserRole.management, UserRole.admin)),
    db: Session = Depends(get_db),
) -> ServiceDetailOut:
    svc = db.get(Service, service_id)
    if svc is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Service not found")

    updates = payload.model_dump(exclude_unset=True)
    if "office_id" in updates and db.get(Office, updates["office_id"]) is None:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid office_id")

    for field, value in updates.items():
        setattr(svc, field, value)

    db.add(AuditLog(user_id=current_user.id, action="service_updated", detail=f"Service {svc.id}"))
    db.commit()
    db.refresh(svc)
    return _to_service_detail(svc)


@router.get("/api/offices", response_model=list[OfficeOut])
def list_offices(
    _: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[OfficeOut]:
    offices = db.scalars(select(Office).order_by(Office.name)).all()
    return [OfficeOut.model_validate(o) for o in offices]


@router.post("/api/offices", response_model=OfficeOut, status_code=201)
def create_office(payload: OfficeCreate, current_user: User = Depends(require_role(UserRole.management, UserRole.admin)), db: Session = Depends(get_db)):
    if db.get(Office, payload.id) is not None:
        raise HTTPException(status_code=409, detail="Office id already exists")
    office = Office(**payload.model_dump())
    db.add(office)
    db.add(AuditLog(user_id=current_user.id, action="office_created", detail=f"Office {office.id}"))
    db.commit(); db.refresh(office)
    return OfficeOut.model_validate(office)


@router.put("/api/offices/{office_id}", response_model=OfficeOut)
def update_office(office_id: str, payload: OfficeUpdate, current_user: User = Depends(require_role(UserRole.management, UserRole.admin)), db: Session = Depends(get_db)):
    office = db.get(Office, office_id)
    if office is None:
        raise HTTPException(status_code=404, detail="Office not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        if v is not None:
            setattr(office, k, v)
    db.add(AuditLog(user_id=current_user.id, action="office_updated", detail=f"Office {office_id}"))
    db.commit(); db.refresh(office)
    return OfficeOut.model_validate(office)


@router.delete("/api/offices/{office_id}")
def delete_office(office_id: str, current_user: User = Depends(require_role(UserRole.management, UserRole.admin)), db: Session = Depends(get_db)):
    office = db.get(Office, office_id)
    if office is None:
        raise HTTPException(status_code=404, detail="Office not found")
    if db.scalar(select(Service.id).where(Service.office_id == office_id)) is not None:
        raise HTTPException(status_code=409, detail="Office has services; reassign them first")
    db.delete(office)
    db.add(AuditLog(user_id=current_user.id, action="office_deleted", detail=f"Office {office_id}"))
    db.commit()
    return {"status": "deleted", "id": office_id}


@router.delete("/api/services/{service_id}")
def delete_service(service_id: str, current_user: User = Depends(require_role(UserRole.management, UserRole.admin)), db: Session = Depends(get_db)):
    svc = db.get(Service, service_id)
    if svc is None:
        raise HTTPException(status_code=404, detail="Service not found")
    db.delete(svc)
    db.add(AuditLog(user_id=current_user.id, action="service_deleted", detail=f"Service {service_id}"))
    db.commit()
    return {"status": "deleted", "id": service_id}
