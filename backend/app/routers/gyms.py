from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AuditLog, Gym, Plan
from app.schemas import GymProvisionRequest, GymProvisionResponse, PlanSummary
from app.utils import normalize_indian_phone

router = APIRouter(prefix="/api/v1/gyms", tags=["Gyms"])

DEFAULT_INDIAN_PLANS = [
    {"name": "Monthly", "duration_months": 1, "base_fee_paise": 120_000, "joining_fee_paise": 50_000, "gst_percent": 0},
    {"name": "Quarterly", "duration_months": 3, "base_fee_paise": 320_000, "joining_fee_paise": 50_000, "gst_percent": 0},
    {"name": "Half-Yearly", "duration_months": 6, "base_fee_paise": 580_000, "joining_fee_paise": 0, "gst_percent": 0},
    {"name": "Yearly", "duration_months": 12, "base_fee_paise": 999_900, "joining_fee_paise": 0, "gst_percent": 0},
]


@router.post("/provision", response_model=GymProvisionResponse, status_code=201)
def provision_gym(payload: GymProvisionRequest, db: Session = Depends(get_db)):
    try:
        owner_phone = normalize_indian_phone(payload.owner_phone)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    gym = Gym(
        name=payload.name.strip(),
        slug=payload.slug.strip(),
        owner_name=payload.owner_name.strip(),
        owner_phone=owner_phone,
        owner_email=payload.owner_email,
        timezone=payload.timezone,
        whatsapp_phone_number_id=payload.whatsapp_phone_number_id,
        razorpay_webhook_secret=payload.razorpay_webhook_secret,
        upi_id=payload.upi_id or f"{payload.slug.replace('-', '')}@okicici",
        address=payload.address,
    )
    db.add(gym)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail=f"Gym slug '{payload.slug}' already exists")

    plans: list[Plan] = []
    for item in DEFAULT_INDIAN_PLANS:
        plan = Plan(gym_id=gym.id, **item)
        db.add(plan)
        plans.append(plan)

    db.flush()
    db.add(
        AuditLog(
            gym_id=gym.id,
            actor="SUPER_ADMIN",
            action="GYM_PROVISIONED",
            entity_type="GYM",
            entity_id=gym.id,
            reason="White-label tenant provisioned with default plans",
            metadata_json={"slug": gym.slug},
        )
    )
    db.commit()

    return GymProvisionResponse(
        gym_id=gym.id,
        slug=gym.slug,
        name=gym.name,
        plans=[
            PlanSummary(
                id=p.id,
                name=p.name,
                duration_months=p.duration_months,
                base_fee_paise=p.base_fee_paise,
                joining_fee_paise=p.joining_fee_paise,
                gst_percent=p.gst_percent,
            )
            for p in plans
        ],
    )
