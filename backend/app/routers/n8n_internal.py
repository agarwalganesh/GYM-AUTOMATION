from datetime import datetime, time
from zoneinfo import ZoneInfo
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    CheckIn,
    Gym,
    Member,
    MemberStatus,
    Payment,
    PaymentMode,
    PaymentStatus,
)
from app.schemas import DailySummaryItem, DueReminderItem, MarkRemindedRequest
from app.utils import get_local_date, require_n8n_internal_key

router = APIRouter(
    prefix="/api/v1/internal/n8n",
    tags=["n8n Internal"],
    dependencies=[Depends(require_n8n_internal_key)],
)


@router.post("/due-reminders", response_model=list[DueReminderItem])
def get_due_reminders(db: Session = Depends(get_db)):
    """
    Called by n8n at 9:00 AM IST.
    Returns batched members across all active gyms whose expiry is in [3, 0] days,
    with whatsapp_opt_in == True, status != FROZEN, and not already reminded today.
    """
    gyms = db.query(Gym).filter(Gym.is_active.is_(True)).all()
    items: list[DueReminderItem] = []

    for gym in gyms:
        today_local = get_local_date(gym.timezone)
        members = (
            db.query(Member)
            .filter(
                Member.gym_id == gym.id,
                Member.whatsapp_opt_in.is_(True),
                Member.status.in_([MemberStatus.ACTIVE, MemberStatus.EXPIRING_SOON]),
                Member.expiry_date.isnot(None),
            )
            .all()
        )
        for m in members:
            if m.last_reminder_date == today_local or not m.expiry_date:
                continue
            days_left = (m.expiry_date - today_local).days
            if days_left in (3, 0):
                items.append(
                    DueReminderItem(
                        gym_id=gym.id,
                        gym_slug=gym.slug,
                        gym_name=gym.name,
                        whatsapp_phone_number_id=gym.whatsapp_phone_number_id,
                        member_id=m.id,
                        member_code=m.member_code,
                        full_name=m.full_name,
                        phone=m.phone,
                        expiry_date=m.expiry_date,
                        days_remaining=days_left,
                        due_amount_paise=m.due_amount_paise,
                    )
                )

    return items


@router.post("/mark-reminded")
def mark_members_reminded(payload: MarkRemindedRequest, db: Session = Depends(get_db)):
    if not payload.member_ids:
        return {"updated": 0}
    members = db.query(Member).filter(Member.id.in_(payload.member_ids)).all()
    updated = 0
    for m in members:
        gym = db.query(Gym).filter(Gym.id == m.gym_id).first()
        tz = gym.timezone if gym else "Asia/Kolkata"
        m.last_reminder_date = get_local_date(tz)
        updated += 1
    db.commit()
    return {"updated": updated}


@router.get("/daily-summary", response_model=list[DailySummaryItem])
def get_daily_summary(db: Session = Depends(get_db)):
    """
    Called by n8n at 9:00 PM IST.
    Computes each active gym's daily Cash/UPI/Razorpay split, pending baaki, new leads, and check-ins.
    """
    gyms = db.query(Gym).filter(Gym.is_active.is_(True)).all()
    summaries: list[DailySummaryItem] = []

    for gym in gyms:
        tz = ZoneInfo(gym.timezone)
        today_local = get_local_date(gym.timezone)
        start_utc = datetime.combine(today_local, time.min, tzinfo=tz).astimezone(ZoneInfo("UTC"))
        end_utc = datetime.combine(today_local, time.max, tzinfo=tz).astimezone(ZoneInfo("UTC"))

        today_payments = (
            db.query(Payment)
            .filter(
                Payment.gym_id == gym.id,
                Payment.status != PaymentStatus.VOID,
                Payment.created_at >= start_utc,
                Payment.created_at <= end_utc,
            )
            .all()
        )
        cash_p = sum(p.amount_paise for p in today_payments if p.payment_mode == PaymentMode.CASH)
        upi_p = sum(p.amount_paise for p in today_payments if p.payment_mode == PaymentMode.UPI_MANUAL)
        rzp_p = sum(p.amount_paise for p in today_payments if p.payment_mode == PaymentMode.RAZORPAY)

        gym_members = db.query(Member).filter(Member.gym_id == gym.id).all()
        pending_due = sum(m.due_amount_paise for m in gym_members)
        new_leads = sum(
            1
            for m in gym_members
            if m.status == MemberStatus.LEAD and m.created_at.astimezone(tz).date() == today_local
        )
        checkins = (
            db.query(CheckIn)
            .filter(
                CheckIn.gym_id == gym.id,
                CheckIn.checked_in_at >= start_utc,
                CheckIn.checked_in_at <= end_utc,
            )
            .count()
        )

        summaries.append(
            DailySummaryItem(
                gym_id=gym.id,
                gym_slug=gym.slug,
                gym_name=gym.name,
                owner_name=gym.owner_name,
                owner_phone=gym.owner_phone,
                local_date=today_local,
                cash_paise=cash_p,
                upi_paise=upi_p,
                razorpay_paise=rzp_p,
                total_collected_paise=cash_p + upi_p + rzp_p,
                total_pending_due_paise=pending_due,
                new_leads_count=new_leads,
                checkins_count=checkins,
            )
        )

    return summaries
