from datetime import timedelta
import uuid
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    AuditLog,
    CheckIn,
    CheckInStatus,
    Gym,
    Member,
    MemberStatus,
    Payment,
    PaymentMode,
    PaymentStatus,
    Plan,
)
from app.schemas import (
    CheckInRequest,
    CheckInResponse,
    FreezeMemberRequest,
    ManualUpiPaymentRequest,
    MemberRegisterRequest,
    MemberRegisterResponse,
    VoidPaymentRequest,
)
from app.utils import (
    calculate_plan_total_paise,
    compute_cycle_dates,
    get_local_date,
    normalize_indian_phone,
    validate_12_digit_utr,
)

router = APIRouter(tags=["Members & Operations"])


def _get_gym_by_slug(db: Session, slug: str) -> Gym:
    gym = db.query(Gym).filter(Gym.slug == slug, Gym.is_active.is_(True)).first()
    if not gym:
        raise HTTPException(status_code=404, detail=f"Active gym '{slug}' not found")
    return gym


def _next_member_code(db: Session, gym_id: str) -> str:
    count = db.query(func.count(Member.id)).filter(Member.gym_id == gym_id).scalar() or 0
    return f"GYM-{count + 1:03d}"


@router.post("/api/v1/public/{slug}/register", response_model=MemberRegisterResponse, status_code=201)
def register_member_or_lead(
    slug: str,
    payload: MemberRegisterRequest,
    db: Session = Depends(get_db),
):
    gym = _get_gym_by_slug(db, slug)
    try:
        phone = normalize_indian_phone(payload.phone)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    existing = (
        db.query(Member)
        .filter(Member.gym_id == gym.id, Member.phone == phone)
        .first()
    )
    if existing:
        raise HTTPException(status_code=409, detail="Member with this phone already exists in this gym")

    today_local = get_local_date(gym.timezone)
    member_code = _next_member_code(db, gym.id)

    if payload.is_lead_only or not payload.plan_id:
        lead = Member(
            gym_id=gym.id,
            member_code=member_code,
            full_name=payload.full_name.strip(),
            phone=phone,
            whatsapp_opt_in=payload.whatsapp_opt_in,
            status=MemberStatus.LEAD,
        )
        db.add(lead)
        db.commit()
        return MemberRegisterResponse(
            member_id=lead.id,
            member_code=lead.member_code,
            normalized_phone=lead.phone,
            status=lead.status.value,
            start_date=None,
            expiry_date=None,
            total_payable_paise=0,
            paid_paise=0,
            due_amount_paise=0,
        )

    plan = (
        db.query(Plan)
        .filter(Plan.id == payload.plan_id, Plan.gym_id == gym.id)
        .first()
    )
    if not plan:
        raise HTTPException(status_code=404, detail="Plan not found for this gym")

    total_payable = calculate_plan_total_paise(
        plan.base_fee_paise, plan.joining_fee_paise, plan.gst_percent
    )
    if payload.upfront_paid_paise > total_payable:
        raise HTTPException(status_code=400, detail="Paid amount exceeds total plan fee")

    if payload.upfront_paid_paise > 0 and payload.payment_mode == "UPI_MANUAL":
        utr = validate_12_digit_utr(payload.external_ref_id)
    else:
        utr = payload.external_ref_id

    due_amount = total_payable - payload.upfront_paid_paise
    threshold_met = payload.upfront_paid_paise >= total_payable

    # Edge case: Partial payment (Udhaar) only extends expiry_date if threshold is met OR owner approved grace
    if threshold_met or payload.grace_approved:
        start_dt, expiry_dt = compute_cycle_dates(today_local, plan.duration_months)
        status = MemberStatus.ACTIVE
    else:
        start_dt = today_local
        expiry_dt = None
        status = MemberStatus.LEAD

    member = Member(
        gym_id=gym.id,
        member_code=member_code,
        full_name=payload.full_name.strip(),
        phone=phone,
        whatsapp_opt_in=payload.whatsapp_opt_in,
        status=status,
        current_plan_id=plan.id,
        start_date=start_dt,
        expiry_date=expiry_dt,
        due_amount_paise=due_amount,
        renewal_threshold_paise=total_payable,
        total_paid_for_cycle_paise=payload.upfront_paid_paise,
        grace_approved=payload.grace_approved,
    )
    db.add(member)
    db.flush()

    if payload.upfront_paid_paise > 0:
        payment = Payment(
            gym_id=gym.id,
            member_id=member.id,
            amount_paise=payload.upfront_paid_paise,
            payment_mode=PaymentMode(payload.payment_mode),
            external_ref_id=utr,
            status=PaymentStatus.PAID if due_amount == 0 else PaymentStatus.PARTIAL,
            recorded_by=payload.recorded_by,
        )
        db.add(payment)

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail="Duplicate external_ref_id / 12-digit UTR detected",
        )

    return MemberRegisterResponse(
        member_id=member.id,
        member_code=member.member_code,
        normalized_phone=member.phone,
        status=member.status.value,
        start_date=member.start_date,
        expiry_date=member.expiry_date,
        total_payable_paise=total_payable,
        paid_paise=payload.upfront_paid_paise,
        due_amount_paise=due_amount,
    )


@router.post("/api/v1/public/{slug}/checkin", response_model=CheckInResponse)
def member_qr_checkin(
    slug: str,
    payload: CheckInRequest,
    db: Session = Depends(get_db),
):
    gym = _get_gym_by_slug(db, slug)
    event_id = payload.client_event_id or str(uuid.uuid4())

    raw = payload.phone_or_code.strip()
    member = None
    if raw.upper().startswith("GYM-"):
        member = (
            db.query(Member)
            .filter(Member.gym_id == gym.id, Member.member_code == raw.upper())
            .first()
        )
    else:
        try:
            norm_phone = normalize_indian_phone(raw)
        except ValueError:
            norm_phone = raw
        member = (
            db.query(Member)
            .filter(Member.gym_id == gym.id, Member.phone == norm_phone)
            .first()
        )

    if not member:
        raise HTTPException(status_code=404, detail="Member not found")

    existing_evt = (
        db.query(CheckIn)
        .filter(CheckIn.gym_id == gym.id, CheckIn.client_event_id == event_id)
        .first()
    )
    today_local = get_local_date(gym.timezone)
    remaining_days = (
        (member.expiry_date - today_local).days if member.expiry_date else None
    )

    if existing_evt:
        return CheckInResponse(
            duplicate=True,
            member_id=member.id,
            member_code=member.member_code,
            full_name=member.full_name,
            status_at_checkin=existing_evt.status_at_checkin.value,  # type: ignore[arg-type]
            remaining_days=remaining_days,
            due_amount_paise=member.due_amount_paise,
            alert_message="Offline check-in already synced.",
        )

    if member.status == MemberStatus.FROZEN or not member.expiry_date or (remaining_days is not None and remaining_days < 0):
        checkin_status = CheckInStatus.EXPIRED_WARNING
        alert_msg = (
            "Membership is FROZEN — unfreeze at desk."
            if member.status == MemberStatus.FROZEN
            else f"ALERT: Membership expired! Renew at desk."
        )
    elif member.due_amount_paise > 0:
        checkin_status = CheckInStatus.DUE_WARNING
        alert_msg = f"REMINDER: ₹{member.due_amount_paise / 100:.0f} Baaki pending!"
    else:
        checkin_status = CheckInStatus.ALLOWED
        alert_msg = f"Welcome {member.full_name}! {remaining_days} days left."

    checkin = CheckIn(
        gym_id=gym.id,
        member_id=member.id,
        client_event_id=event_id,
        status_at_checkin=checkin_status,
    )
    db.add(checkin)
    db.commit()

    return CheckInResponse(
        duplicate=False,
        member_id=member.id,
        member_code=member.member_code,
        full_name=member.full_name,
        status_at_checkin=checkin_status.value,  # type: ignore[arg-type]
        remaining_days=remaining_days,
        due_amount_paise=member.due_amount_paise,
        alert_message=alert_msg,
    )


@router.post("/api/v1/gyms/{slug}/payments/manual-upi", status_code=201)
def record_manual_upi_payment(
    slug: str,
    payload: ManualUpiPaymentRequest,
    db: Session = Depends(get_db),
):
    gym = _get_gym_by_slug(db, slug)
    utr = validate_12_digit_utr(payload.utr_number)

    member = (
        db.query(Member)
        .filter(Member.id == payload.member_id, Member.gym_id == gym.id)
        .first()
    )
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")

    payment = Payment(
        gym_id=gym.id,
        member_id=member.id,
        amount_paise=payload.amount_paise,
        payment_mode=PaymentMode.UPI_MANUAL,
        external_ref_id=utr,
        status=PaymentStatus.PAID,
        recorded_by=payload.recorded_by,
    )
    db.add(payment)

    member.total_paid_for_cycle_paise += payload.amount_paise
    member.due_amount_paise = max(0, member.due_amount_paise - payload.amount_paise)
    if payload.grace_approved:
        member.grace_approved = True

    if member.current_plan_id and (
        member.due_amount_paise == 0 or member.grace_approved
    ):
        plan = db.query(Plan).filter(Plan.id == member.current_plan_id).first()
        if plan and not member.expiry_date:
            start_dt, expiry_dt = compute_cycle_dates(
                get_local_date(gym.timezone), plan.duration_months
            )
            member.start_date = start_dt
            member.expiry_date = expiry_dt
            member.status = MemberStatus.ACTIVE

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Anti-fraud block: UTR {utr} has already been used.",
        )

    return {
        "payment_id": payment.id,
        "utr": utr,
        "due_amount_paise": member.due_amount_paise,
        "expiry_date": member.expiry_date,
    }


@router.post("/api/v1/gyms/{slug}/payments/{payment_id}/void")
def void_payment(
    slug: str,
    payment_id: str,
    payload: VoidPaymentRequest,
    db: Session = Depends(get_db),
):
    gym = _get_gym_by_slug(db, slug)
    payment = (
        db.query(Payment)
        .filter(Payment.id == payment_id, Payment.gym_id == gym.id)
        .first()
    )
    if not payment:
        raise HTTPException(status_code=404, detail="Payment not found")
    if payment.status == PaymentStatus.VOID:
        raise HTTPException(status_code=400, detail="Payment is already voided")

    payment.status = PaymentStatus.VOID
    payment.void_reason = payload.reason.strip()

    member = db.query(Member).filter(Member.id == payment.member_id).first()
    if member:
        member.due_amount_paise += payment.amount_paise
        member.total_paid_for_cycle_paise = max(
            0, member.total_paid_for_cycle_paise - payment.amount_paise
        )

    db.add(
        AuditLog(
            gym_id=gym.id,
            actor=payload.actor,
            action="PAYMENT_VOID",
            entity_type="PAYMENT",
            entity_id=payment.id,
            reason=payload.reason.strip(),
            metadata_json={
                "amount_paise": payment.amount_paise,
                "payment_mode": payment.payment_mode.value,
                "external_ref_id": payment.external_ref_id,
            },
        )
    )
    db.commit()
    return {"ok": True, "payment_id": payment.id, "status": payment.status.value}


@router.post("/api/v1/gyms/{slug}/members/{member_id}/freeze")
def freeze_member(
    slug: str,
    member_id: str,
    payload: FreezeMemberRequest,
    db: Session = Depends(get_db),
):
    gym = _get_gym_by_slug(db, slug)
    member = (
        db.query(Member)
        .filter(Member.id == member_id, Member.gym_id == gym.id)
        .first()
    )
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if member.status == MemberStatus.FROZEN:
        raise HTTPException(status_code=400, detail="Member is already frozen")

    member.pre_freeze_status = member.status
    member.status = MemberStatus.FROZEN
    member.frozen_at = func.now()

    db.add(
        AuditLog(
            gym_id=gym.id,
            actor=payload.actor,
            action="MEMBER_FREEZE",
            entity_type="MEMBER",
            entity_id=member.id,
            reason=payload.reason,
            metadata_json={"expiry_date": str(member.expiry_date)},
        )
    )
    db.commit()
    return {"ok": True, "status": member.status.value}


@router.post("/api/v1/gyms/{slug}/members/{member_id}/unfreeze")
def unfreeze_member(
    slug: str,
    member_id: str,
    payload: FreezeMemberRequest,
    db: Session = Depends(get_db),
):
    gym = _get_gym_by_slug(db, slug)
    member = (
        db.query(Member)
        .filter(Member.id == member_id, Member.gym_id == gym.id)
        .first()
    )
    if not member:
        raise HTTPException(status_code=404, detail="Member not found")
    if member.status != MemberStatus.FROZEN or not member.frozen_at:
        raise HTTPException(status_code=400, detail="Member is not currently frozen")

    today_local = get_local_date(gym.timezone)
    frozen_date = member.frozen_at.date()
    frozen_days = max(0, (today_local - frozen_date).days)

    if member.expiry_date and frozen_days > 0:
        member.expiry_date = member.expiry_date + timedelta(days=frozen_days)

    member.status = member.pre_freeze_status or MemberStatus.ACTIVE
    member.pre_freeze_status = None
    member.frozen_at = None

    db.add(
        AuditLog(
            gym_id=gym.id,
            actor=payload.actor,
            action="MEMBER_UNFREEZE",
            entity_type="MEMBER",
            entity_id=member.id,
            reason=payload.reason,
            metadata_json={
                "frozen_days_shifted": frozen_days,
                "new_expiry_date": str(member.expiry_date),
            },
        )
    )
    db.commit()
    return {
        "ok": True,
        "frozen_days_shifted": frozen_days,
        "expiry_date": member.expiry_date,
        "status": member.status.value,
    }
