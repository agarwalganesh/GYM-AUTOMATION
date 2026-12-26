import os
from datetime import timedelta
from sqlalchemy.orm import Session

from app.models import (
    CheckIn,
    CheckInStatus,
    Gym,
    Member,
    MemberStatus,
    Payment,
    PaymentMode,
    PaymentStatus,
    Plan,
    WhatsAppOutboxLog,
)
from app.utils import add_calendar_months, get_local_date, normalize_indian_phone

DEMO_GYM_SLUG = "iron-pulse-fitness"


def seed_dummy_gym(db: Session, force_reset: bool = False) -> Gym:
    """
    Auto-seeds 'Iron Pulse Fitness (Demo Gym)' owned by Ganesh Agarwal
    with 12 realistic Indian gym profiles:
      - 4 Active Members (paid in full, regular check-ins)
      - 3 Expiring Soon Members (today & +3 days)
      - 3 Members with Pending Dues (Baaki)
      - 2 Hot Leads (WhatsApp inquiry)
    """
    owner_phone_raw = os.getenv("OWNER_WHATSAPP_NUMBER", "916375476136")
    owner_phone = normalize_indian_phone(owner_phone_raw)

    existing = db.query(Gym).filter(Gym.slug == DEMO_GYM_SLUG).first()
    if existing and not force_reset:
        return existing

    if existing and force_reset:
        db.delete(existing)
        db.flush()

    gym = Gym(
        name="Iron Pulse Fitness (Demo Gym)",
        slug=DEMO_GYM_SLUG,
        owner_name="Ganesh Agarwal",
        owner_phone=owner_phone,
        owner_email="ganesh@ironpulse.in",
        timezone="Asia/Kolkata",
        whatsapp_phone_number_id=os.getenv("WHATSAPP_PHONE_ID", "123456789012345"),
        razorpay_webhook_secret=os.getenv("RAZORPAY_WEBHOOK_SECRET", "whsec_demo_secret"),
        upi_id="ganeshagarwal@ybl",
        address="2nd Floor, MP Nagar Zone 2, Bhopal, MP 462011",
        opening_hours="5:30 AM - 10:30 PM",
        is_active=True,
    )
    db.add(gym)
    db.flush()

    plans_spec = [
        ("Monthly", 1, 120_000, 0, 0),
        ("Quarterly", 3, 300_000, 0, 0),
        ("Half-Yearly", 6, 550_000, 0, 0),
        ("Yearly", 12, 999_900, 0, 0),
    ]
    plans: dict[str, Plan] = {}
    for name, months, fee, join_fee, gst in plans_spec:
        p = Plan(
            gym_id=gym.id,
            name=name,
            duration_months=months,
            base_fee_paise=fee,
            joining_fee_paise=join_fee,
            gst_percent=gst,
        )
        db.add(p)
        plans[name] = p
    db.flush()

    today = get_local_date(gym.timezone)

    profiles = [
        # 4 Active Members (Paid in full)
        ("GYM-001", "Aarav Sharma", "919826011001", MemberStatus.ACTIVE, "Yearly", -20, 345, 999_900, 0, PaymentMode.RAZORPAY, "pay_demo_001"),
        ("GYM-002", "Priya Verma", "919826011002", MemberStatus.ACTIVE, "Half-Yearly", -15, 165, 550_000, 0, PaymentMode.UPI_MANUAL, "412345678902"),
        ("GYM-003", "Vikram Rathore", "919826011003", MemberStatus.ACTIVE, "Quarterly", -10, 80, 300_000, 0, PaymentMode.CASH, None),
        ("GYM-004", "Ananya Nair", "919826011004", MemberStatus.ACTIVE, "Monthly", -5, 25, 120_000, 0, PaymentMode.UPI_MANUAL, "412345678904"),
        # 3 Expiring Soon Members (today and +3 days)
        ("GYM-005", "Rohit Patel", "919826011005", MemberStatus.EXPIRING_SOON, "Monthly", -30, 0, 120_000, 0, PaymentMode.CASH, None),
        ("GYM-006", "Sneha Kulkarni", "919826011006", MemberStatus.EXPIRING_SOON, "Quarterly", -87, 3, 300_000, 0, PaymentMode.UPI_MANUAL, "412345678906"),
        ("GYM-007", "Arjun Tiwari", "919826011007", MemberStatus.EXPIRING_SOON, "Monthly", -27, 3, 120_000, 0, PaymentMode.RAZORPAY, "pay_demo_007"),
        # 3 Members with Pending Dues (Baaki)
        ("GYM-008", "Kabir Khan", "919826011008", MemberStatus.ACTIVE, "Quarterly", -12, 78, 180_000, 120_000, PaymentMode.UPI_MANUAL, "412345678908"),
        ("GYM-009", "Pooja Deshmukh", "919826011009", MemberStatus.ACTIVE, "Half-Yearly", -8, 172, 350_000, 200_000, PaymentMode.CASH, None),
        ("GYM-010", "Manish Yadav", "919826011010", MemberStatus.EXPIRED, "Monthly", -35, -5, 70_000, 50_000, PaymentMode.CASH, None),
        # 2 Hot Leads
        ("GYM-011", "Siddharth Mehta", "919826011011", MemberStatus.LEAD, None, 0, 0, 0, 0, PaymentMode.CASH, None),
        ("GYM-012", "Riya Saxena", "919826011012", MemberStatus.LEAD, None, 0, 0, 0, 0, PaymentMode.CASH, None),
    ]

    for idx, (code, name, phone, status, plan_name, start_off, exp_off, paid_p, due_p, mode, ext_ref) in enumerate(profiles):
        plan = plans.get(plan_name) if plan_name else None
        start_dt = today + timedelta(days=start_off) if plan else None
        exp_dt = (
            add_calendar_months(start_dt, plan.duration_months) - timedelta(days=1)
            if start_dt and plan and exp_off > 10
            else (today + timedelta(days=exp_off) if plan else None)
        )
        m = Member(
            gym_id=gym.id,
            member_code=code,
            full_name=name,
            phone=phone,
            whatsapp_opt_in=True,
            status=status,
            current_plan_id=plan.id if plan else None,
            start_date=start_dt,
            expiry_date=exp_dt,
            due_amount_paise=due_p,
            renewal_threshold_paise=plan.base_fee_paise if plan else 0,
            total_paid_for_cycle_paise=paid_p,
            grace_approved=due_p > 0,
        )
        db.add(m)
        db.flush()

        if paid_p > 0:
            db.add(
                Payment(
                    gym_id=gym.id,
                    member_id=m.id,
                    amount_paise=paid_p,
                    payment_mode=mode,
                    external_ref_id=ext_ref,
                    status=PaymentStatus.PAID if due_p == 0 else PaymentStatus.PARTIAL,
                    recorded_by="DEMO_SEED",
                )
            )

        if idx < 4:
            db.add(
                CheckIn(
                    gym_id=gym.id,
                    member_id=m.id,
                    status_at_checkin=CheckInStatus.ALLOWED,
                )
            )

    db.add(
        WhatsAppOutboxLog(
            gym_id=gym.id,
            recipient_role="LEAD",
            recipient_name="Siddharth Mehta",
            recipient_phone="919826011011",
            message_type="LEAD_AUTOREPLY",
            body="Namaste Siddharth! Iron Pulse Fitness Monthly ₹1,200, Quarterly ₹3,000, Yearly ₹9,999. Scan attached PhonePe QR (GANESH AGARWAL) to book your trial slot!",
            media_url="/assets/phonepe-qr.jpg",
            delivery_mode=os.getenv("WHATSAPP_MODE", "SANDBOX"),
            status="SIMULATED",
        )
    )

    db.commit()
    return gym
