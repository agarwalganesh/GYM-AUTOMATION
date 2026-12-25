import json
import re
from fastapi import APIRouter, Depends, Header, HTTPException, Request
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    AuditLog,
    Gym,
    Member,
    MemberStatus,
    Payment,
    PaymentMode,
    PaymentStatus,
    Plan,
)
from app.schemas import (
    RazorpayWebhookResponse,
    WhatsAppInboundRequest,
    WhatsAppInboundResponse,
)
from app.utils import (
    calculate_plan_total_paise,
    compute_cycle_dates,
    get_local_date,
    normalize_indian_phone,
    verify_hmac_sha256,
)

router = APIRouter(prefix="/api/v1/webhooks", tags=["Webhooks"])

INQUIRY_PATTERN = re.compile(r"\b(fees?|plans?|pricing|location|address|timings?|trial)\b", re.I)


@router.post("/razorpay/{slug}", response_model=RazorpayWebhookResponse)
async def razorpay_webhook(
    slug: str,
    request: Request,
    x_razorpay_signature: str = Header(default=""),
    db: Session = Depends(get_db),
):
    gym = db.query(Gym).filter(Gym.slug == slug, Gym.is_active.is_(True)).first()
    if not gym:
        raise HTTPException(status_code=404, detail="Gym not found")

    raw_body = await request.body()
    if not verify_hmac_sha256(raw_body, x_razorpay_signature, gym.razorpay_webhook_secret):
        raise HTTPException(status_code=401, detail="Invalid Razorpay signature")

    data = json.loads(raw_body.decode("utf-8"))
    event = data.get("event")
    if event not in {"payment.captured", "payment_link.paid"}:
        return RazorpayWebhookResponse(ok=True, duplicate=False)

    pay_entity = (data.get("payload") or {}).get("payment", {}).get("entity", {})
    link_entity = (data.get("payload") or {}).get("payment_link", {}).get("entity", {})

    external_ref_id = pay_entity.get("id") or link_entity.get("id")
    amount_paise = int(pay_entity.get("amount") or link_entity.get("amount_paid") or 0)
    notes = pay_entity.get("notes") or link_entity.get("notes") or {}
    member_id = notes.get("member_id")
    plan_id = notes.get("plan_id")

    if not external_ref_id or amount_paise <= 0 or not member_id:
        raise HTTPException(status_code=400, detail="Missing Razorpay payment metadata")

    existing_payment = (
        db.query(Payment).filter(Payment.external_ref_id == external_ref_id).first()
    )
    if existing_payment:
        return RazorpayWebhookResponse(
            ok=True,
            duplicate=True,
            member_id=existing_payment.member_id,
        )

    member = (
        db.query(Member)
        .filter(Member.id == member_id, Member.gym_id == gym.id)
        .first()
    )
    if not member:
        raise HTTPException(status_code=404, detail="Member not found for gym")

    payment = Payment(
        gym_id=gym.id,
        member_id=member.id,
        amount_paise=amount_paise,
        payment_mode=PaymentMode.RAZORPAY,
        external_ref_id=external_ref_id,
        status=PaymentStatus.PAID,
        recorded_by="RAZORPAY_WEBHOOK",
    )
    db.add(payment)

    member.total_paid_for_cycle_paise += amount_paise
    member.due_amount_paise = max(0, member.due_amount_paise - amount_paise)

    target_plan_id = plan_id or member.current_plan_id
    if target_plan_id:
        plan = db.query(Plan).filter(Plan.id == target_plan_id, Plan.gym_id == gym.id).first()
        if plan:
            threshold = calculate_plan_total_paise(
                plan.base_fee_paise,
                0 if member.expiry_date else plan.joining_fee_paise,
                plan.gst_percent,
            )
            member.current_plan_id = plan.id
            if member.due_amount_paise == 0 or member.total_paid_for_cycle_paise >= threshold or member.grace_approved:
                start_dt, expiry_dt = compute_cycle_dates(
                    get_local_date(gym.timezone),
                    plan.duration_months,
                    existing_expiry=member.expiry_date,
                )
                member.start_date = start_dt
                member.expiry_date = expiry_dt
                member.status = MemberStatus.ACTIVE

    receipt_no = f"RCPT-{external_ref_id[-8:].upper()}"
    db.add(
        AuditLog(
            gym_id=gym.id,
            actor="RAZORPAY_WEBHOOK",
            action="RAZORPAY_CAPTURED",
            entity_type="PAYMENT",
            entity_id=member.id,
            reason="Verified Razorpay webhook processed",
            metadata_json={"external_ref_id": external_ref_id, "receipt": receipt_no},
        )
    )

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        return RazorpayWebhookResponse(ok=True, duplicate=True, member_id=member.id)

    return RazorpayWebhookResponse(
        ok=True,
        duplicate=False,
        member_id=member.id,
        due_amount_paise=member.due_amount_paise,
        expiry_date=member.expiry_date,
        receipt_number=receipt_no,
    )


@router.post("/whatsapp/{slug}", response_model=WhatsAppInboundResponse)
def whatsapp_inbound_lookup(
    slug: str,
    payload: WhatsAppInboundRequest,
    db: Session = Depends(get_db),
):
    gym = db.query(Gym).filter(Gym.slug == slug, Gym.is_active.is_(True)).first()
    if not gym:
        raise HTTPException(status_code=404, detail="Gym not found")

    phone = normalize_indian_phone(payload.from_phone)
    member = (
        db.query(Member)
        .filter(Member.gym_id == gym.id, Member.phone == phone)
        .first()
    )
    lead_created = False
    if not member:
        count = db.query(Member).filter(Member.gym_id == gym.id).count()
        member = Member(
            gym_id=gym.id,
            member_code=f"GYM-{count + 1:03d}",
            full_name=payload.sender_name or f"Lead {phone[-4:]}",
            phone=phone,
            whatsapp_opt_in=True,
            status=MemberStatus.LEAD,
        )
        db.add(member)
        db.commit()
        lead_created = True

    matched = bool(INQUIRY_PATTERN.search(payload.message_text))
    if not matched:
        return WhatsAppInboundResponse(
            lead_created=lead_created,
            member_id=member.id,
            matched_keyword=False,
        )

    plans = db.query(Plan).filter(Plan.gym_id == gym.id).all()
    lines = [
        f"Namaste! Welcome to *{gym.name}* 💪",
        "",
        "*Membership Plans:*",
    ]
    for p in plans:
        total_inr = calculate_plan_total_paise(p.base_fee_paise, p.joining_fee_paise, p.gst_percent) / 100
        lines.append(f"• *{p.name}*: ₹{total_inr:,.0f}")
    lines.extend([
        "",
        f"⏰ *Timings:* {gym.opening_hours}",
        f"📍 *Location:* {gym.address or gym.slug}",
    ])

    return WhatsAppInboundResponse(
        lead_created=lead_created,
        member_id=member.id,
        matched_keyword=True,
        reply_text="\n".join(lines),
    )
