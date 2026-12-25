from datetime import date, datetime
from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator
import re


class GymProvisionRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    slug: str = Field(..., min_length=3, max_length=64, pattern=r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
    owner_name: str = Field(..., min_length=2, max_length=120)
    owner_phone: str = Field(..., min_length=10, max_length=20)
    owner_email: Optional[str] = None
    timezone: str = "Asia/Kolkata"
    whatsapp_phone_number_id: Optional[str] = None
    razorpay_webhook_secret: str = Field(default="whsec_change_me", min_length=8)
    upi_id: Optional[str] = None
    address: Optional[str] = None

    @field_validator("slug")
    @classmethod
    def check_reserved_slug(cls, v: str) -> str:
        reserved = {"admin", "api", "login", "dashboard", "checkin", "webhooks", "internal", "health"}
        if v in reserved:
            raise ValueError(f"Slug '{v}' is reserved")
        return v


class PlanSummary(BaseModel):
    id: str
    name: str
    duration_months: int
    base_fee_paise: int
    joining_fee_paise: int
    gst_percent: int


class GymProvisionResponse(BaseModel):
    gym_id: str
    slug: str
    name: str
    plans: list[PlanSummary]


class MemberRegisterRequest(BaseModel):
    full_name: str = Field(..., min_length=2, max_length=120)
    phone: str = Field(..., min_length=10, max_length=20)
    plan_id: Optional[str] = None
    whatsapp_opt_in: bool = True
    upfront_paid_paise: int = Field(default=0, ge=0)
    payment_mode: Literal["CASH", "UPI_MANUAL", "RAZORPAY"] = "CASH"
    external_ref_id: Optional[str] = None  # 12-digit UTR for UPI_MANUAL
    grace_approved: bool = False
    is_lead_only: bool = False
    recorded_by: str = "FRONT_DESK"

    @field_validator("external_ref_id")
    @classmethod
    def validate_utr_if_provided(cls, v: Optional[str]) -> Optional[str]:
        if v is not None and v.strip() == "":
            return None
        return v.strip() if v else None


class MemberRegisterResponse(BaseModel):
    member_id: str
    member_code: str
    normalized_phone: str
    status: str
    start_date: Optional[date]
    expiry_date: Optional[date]
    total_payable_paise: int
    paid_paise: int
    due_amount_paise: int


class CheckInRequest(BaseModel):
    phone_or_code: str = Field(..., min_length=3, max_length=30)
    client_event_id: Optional[str] = None


class CheckInResponse(BaseModel):
    duplicate: bool
    member_id: str
    member_code: str
    full_name: str
    status_at_checkin: Literal["ALLOWED", "EXPIRED_WARNING", "DUE_WARNING"]
    remaining_days: Optional[int]
    due_amount_paise: int
    alert_message: str


class ManualUpiPaymentRequest(BaseModel):
    member_id: str
    amount_paise: int = Field(..., gt=0)
    utr_number: str = Field(..., pattern=r"^[0-9]{12}$")
    recorded_by: str = "FRONT_DESK"
    grace_approved: bool = False


class VoidPaymentRequest(BaseModel):
    reason: str = Field(..., min_length=5, max_length=500)
    actor: str = Field(..., min_length=2, max_length=80)


class FreezeMemberRequest(BaseModel):
    actor: str = "GYM_OWNER"
    reason: str = Field(default="Travel / Medical pause", min_length=3)


class RazorpayWebhookResponse(BaseModel):
    ok: bool
    duplicate: bool
    member_id: Optional[str] = None
    due_amount_paise: Optional[int] = None
    expiry_date: Optional[date] = None
    receipt_number: Optional[str] = None


class WhatsAppInboundRequest(BaseModel):
    from_phone: str
    sender_name: Optional[str] = None
    message_text: str


class WhatsAppInboundResponse(BaseModel):
    lead_created: bool
    member_id: str
    matched_keyword: bool
    reply_text: Optional[str] = None


class DueReminderItem(BaseModel):
    gym_id: str
    gym_slug: str
    gym_name: str
    whatsapp_phone_number_id: Optional[str]
    member_id: str
    member_code: str
    full_name: str
    phone: str
    expiry_date: date
    days_remaining: int
    due_amount_paise: int


class MarkRemindedRequest(BaseModel):
    member_ids: list[str]


class DailySummaryItem(BaseModel):
    gym_id: str
    gym_slug: str
    gym_name: str
    owner_name: str
    owner_phone: str
    local_date: date
    cash_paise: int
    upi_paise: int
    razorpay_paise: int
    total_collected_paise: int
    total_pending_due_paise: int
    new_leads_count: int
    checkins_count: int
