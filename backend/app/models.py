import enum
import uuid
from datetime import date, datetime, timezone

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def gen_uuid() -> str:
    return str(uuid.uuid4())


class MemberStatus(str, enum.Enum):
    LEAD = "LEAD"
    ACTIVE = "ACTIVE"
    EXPIRING_SOON = "EXPIRING_SOON"
    EXPIRED = "EXPIRED"
    FROZEN = "FROZEN"


class PaymentMode(str, enum.Enum):
    RAZORPAY = "RAZORPAY"
    UPI_MANUAL = "UPI_MANUAL"
    CASH = "CASH"


class PaymentStatus(str, enum.Enum):
    PAID = "PAID"
    PARTIAL = "PARTIAL"
    VOID = "VOID"


class CheckInStatus(str, enum.Enum):
    ALLOWED = "ALLOWED"
    EXPIRED_WARNING = "EXPIRED_WARNING"
    DUE_WARNING = "DUE_WARNING"


class Gym(Base):
    __tablename__ = "gyms"

    id = Column(String(36), primary_key=True, default=gen_uuid)
    name = Column(String(120), nullable=False)
    slug = Column(String(64), nullable=False, unique=True, index=True)
    owner_name = Column(String(120), nullable=False)
    owner_phone = Column(String(20), nullable=False)
    owner_email = Column(String(160), nullable=True)
    timezone = Column(String(64), nullable=False, default="Asia/Kolkata")
    whatsapp_phone_number_id = Column(String(64), nullable=True)
    razorpay_webhook_secret = Column(String(128), nullable=False)
    upi_id = Column(String(100), nullable=True)
    address = Column(Text, nullable=True)
    opening_hours = Column(String(80), nullable=False, default="5:30 AM - 10:30 PM")
    is_active = Column(Boolean, nullable=False, default=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    plans = relationship("Plan", back_populates="gym", cascade="all, delete-orphan")
    members = relationship("Member", back_populates="gym", cascade="all, delete-orphan")


class Plan(Base):
    __tablename__ = "plans"
    __table_args__ = (
        UniqueConstraint("gym_id", "name", name="uq_plan_gym_name"),
    )

    id = Column(String(36), primary_key=True, default=gen_uuid)
    gym_id = Column(String(36), ForeignKey("gyms.id", ondelete="CASCADE"), nullable=False, index=True)
    name = Column(String(80), nullable=False)
    duration_months = Column(Integer, nullable=False)
    base_fee_paise = Column(Integer, nullable=False)
    joining_fee_paise = Column(Integer, nullable=False, default=0)
    gst_percent = Column(Integer, nullable=False, default=0)

    gym = relationship("Gym", back_populates="plans")


class Member(Base):
    __tablename__ = "members"
    __table_args__ = (
        UniqueConstraint("gym_id", "phone", name="uq_member_gym_phone"),
        UniqueConstraint("gym_id", "member_code", name="uq_member_gym_code"),
        Index("ix_members_gym_expiry", "gym_id", "expiry_date"),
    )

    id = Column(String(36), primary_key=True, default=gen_uuid)
    gym_id = Column(String(36), ForeignKey("gyms.id", ondelete="CASCADE"), nullable=False, index=True)
    member_code = Column(String(24), nullable=False)
    full_name = Column(String(120), nullable=False)
    phone = Column(String(20), nullable=False)
    whatsapp_opt_in = Column(Boolean, nullable=False, default=True)
    status = Column(Enum(MemberStatus), nullable=False, default=MemberStatus.LEAD)
    current_plan_id = Column(String(36), ForeignKey("plans.id", ondelete="SET NULL"), nullable=True)
    start_date = Column(Date, nullable=True)
    expiry_date = Column(Date, nullable=True)
    due_amount_paise = Column(Integer, nullable=False, default=0)
    renewal_threshold_paise = Column(Integer, nullable=False, default=0)
    total_paid_for_cycle_paise = Column(Integer, nullable=False, default=0)
    grace_approved = Column(Boolean, nullable=False, default=False)
    frozen_at = Column(DateTime(timezone=True), nullable=True)
    pre_freeze_status = Column(Enum(MemberStatus), nullable=True)
    last_reminder_date = Column(Date, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    gym = relationship("Gym", back_populates="members")
    current_plan = relationship("Plan")
    payments = relationship("Payment", back_populates="member", cascade="all, delete-orphan")


class Payment(Base):
    __tablename__ = "payments"
    __table_args__ = (
        UniqueConstraint("external_ref_id", name="uq_payments_external_ref"),
        CheckConstraint("amount_paise > 0", name="chk_payment_positive_amount"),
        Index("ix_payments_gym_created", "gym_id", "created_at"),
    )

    id = Column(String(36), primary_key=True, default=gen_uuid)
    gym_id = Column(String(36), ForeignKey("gyms.id", ondelete="CASCADE"), nullable=False, index=True)
    member_id = Column(String(36), ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)
    amount_paise = Column(Integer, nullable=False)
    payment_mode = Column(Enum(PaymentMode), nullable=False)
    # Stores Razorpay payment_id / payment_link_id OR 12-digit UPI UTR
    external_ref_id = Column(String(128), nullable=True)
    status = Column(Enum(PaymentStatus), nullable=False, default=PaymentStatus.PAID)
    recorded_by = Column(String(80), nullable=False, default="SYSTEM")
    void_reason = Column(Text, nullable=True)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)

    member = relationship("Member", back_populates="payments")


class CheckIn(Base):
    __tablename__ = "check_ins"
    __table_args__ = (
        UniqueConstraint("gym_id", "client_event_id", name="uq_checkin_idempotency"),
        Index("ix_checkins_gym_time", "gym_id", "checked_in_at"),
    )

    id = Column(String(36), primary_key=True, default=gen_uuid)
    gym_id = Column(String(36), ForeignKey("gyms.id", ondelete="CASCADE"), nullable=False, index=True)
    member_id = Column(String(36), ForeignKey("members.id", ondelete="CASCADE"), nullable=False, index=True)
    client_event_id = Column(String(64), nullable=False, default=gen_uuid)
    checked_in_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
    status_at_checkin = Column(Enum(CheckInStatus), nullable=False)


class AuditLog(Base):
    __tablename__ = "audit_logs"
    __table_args__ = (
        Index("ix_audit_gym_created", "gym_id", "created_at"),
    )

    id = Column(String(36), primary_key=True, default=gen_uuid)
    gym_id = Column(String(36), ForeignKey("gyms.id", ondelete="CASCADE"), nullable=False, index=True)
    actor = Column(String(80), nullable=False)
    action = Column(String(64), nullable=False)
    entity_type = Column(String(32), nullable=False)
    entity_id = Column(String(36), nullable=False)
    reason = Column(Text, nullable=False)
    metadata_json = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)


class WhatsAppOutboxLog(Base):
    __tablename__ = "whatsapp_outbox_logs"
    __table_args__ = (
        Index("ix_wa_outbox_gym_created", "gym_id", "created_at"),
    )

    id = Column(String(36), primary_key=True, default=gen_uuid)
    gym_id = Column(String(36), ForeignKey("gyms.id", ondelete="CASCADE"), nullable=False, index=True)
    recipient_role = Column(String(20), nullable=False)  # OWNER | MEMBER | LEAD
    recipient_name = Column(String(120), nullable=False)
    recipient_phone = Column(String(20), nullable=False)
    message_type = Column(String(40), nullable=False)  # DAILY_HISAAB | DUE_REMINDER | EXPIRY_REMINDER | LEAD_AUTOREPLY
    body = Column(Text, nullable=False)
    media_url = Column(String(255), nullable=True)  # e.g. /assets/phonepe-qr.jpg
    delivery_mode = Column(String(16), nullable=False, default="SANDBOX")  # SANDBOX | LIVE
    status = Column(String(24), nullable=False, default="SIMULATED")
    meta_message_id = Column(String(128), nullable=True)
    payload_json = Column(JSON, nullable=False, default=dict)
    created_at = Column(DateTime(timezone=True), nullable=False, default=utcnow)
