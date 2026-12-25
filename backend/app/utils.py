import calendar
import hashlib
import hmac
import os
import re
from datetime import date, datetime, timedelta
from zoneinfo import ZoneInfo
from fastapi import Header, HTTPException

UTR_PATTERN = re.compile(r"^[0-9]{12}$")


def normalize_indian_phone(raw: str) -> str:
    """
    Normalizes Indian phone numbers to '91XXXXXXXXXX' (12 digits, no '+').
    Accepts '9826012345', '09826012345', '+919826012345', '919826012345'.
    """
    digits = re.sub(r"\D", "", raw.strip())
    if len(digits) == 10:
        return f"91{digits}"
    if len(digits) == 11 and digits.startswith("0"):
        return f"91{digits[1:]}"
    if len(digits) == 12 and digits.startswith("91"):
        return digits
    if 10 <= len(digits) <= 15:
        return digits
    raise ValueError(f"Invalid phone number: {raw}")


def add_calendar_months(start: date, months: int) -> date:
    """
    Calendar-accurate month addition with month-end clamping.
    Example: Jan 31 + 1 month -> Feb 28 (or Feb 29 on leap years).
    """
    zero_month = start.month - 1 + months
    target_year = start.year + zero_month // 12
    target_month = (zero_month % 12) + 1
    max_day = calendar.monthrange(target_year, target_month)[1]
    return date(target_year, target_month, min(start.day, max_day))


def compute_cycle_dates(
    today_local: date,
    duration_months: int,
    existing_expiry: date | None = None,
) -> tuple[date, date]:
    """
    Early renewal stacks from existing_expiry + 1 day; late renewal starts today_local.
    """
    if existing_expiry and existing_expiry >= today_local:
        start_dt = existing_expiry + timedelta(days=1)
    else:
        start_dt = today_local
    end_dt = add_calendar_months(start_dt, duration_months) - timedelta(days=1)
    return start_dt, end_dt


def calculate_plan_total_paise(
    base_fee_paise: int, joining_fee_paise: int, gst_percent: int
) -> int:
    gross = base_fee_paise + joining_fee_paise
    gst = round((gross * gst_percent) / 100) if gst_percent > 0 else 0
    return gross + gst


def get_local_date(tz_name: str = "Asia/Kolkata", now_utc: datetime | None = None) -> date:
    now = now_utc or datetime.now(ZoneInfo("UTC"))
    return now.astimezone(ZoneInfo(tz_name)).date()


def verify_hmac_sha256(raw_body: bytes, signature: str, secret: str) -> bool:
    if not signature or not secret:
        return False
    expected = hmac.new(
        secret.encode("utf-8"), raw_body, hashlib.sha256
    ).hexdigest()
    return hmac.compare_digest(expected, signature)


def validate_12_digit_utr(utr: str | None) -> str:
    if not utr or not UTR_PATTERN.match(utr.strip()):
        raise HTTPException(
            status_code=400,
            detail="Manual UPI verification requires a valid 12-digit UTR number.",
        )
    return utr.strip()


def require_n8n_internal_key(
    x_internal_api_key: str | None = Header(default=None),
):
    expected = os.getenv("N8N_INTERNAL_API_KEY", "vyayam_n8n_internal_secret")
    if not x_internal_api_key or not hmac.compare_digest(x_internal_api_key, expected):
        raise HTTPException(status_code=401, detail="Invalid internal API key")
