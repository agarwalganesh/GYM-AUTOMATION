import os
from pathlib import Path
from typing import Optional
import httpx
from sqlalchemy.orm import Session

from app.models import Gym, Member, WhatsAppOutboxLog
from app.utils import get_local_date, normalize_indian_phone

QR_MEDIA_REL_PATH = "/assets/phonepe-qr.jpg"


def _resolve_qr_disk_path() -> Path:
    return Path(__file__).resolve().parents[2] / "public" / "assets" / "phonepe-qr.jpg"


async def _upload_qr_media_to_meta(phone_id: str, token: str) -> Optional[str]:
    qr_path = _resolve_qr_disk_path()
    if not qr_path.exists():
        return None
    url = f"https://graph.facebook.com/v21.0/{phone_id}/media"
    async with httpx.AsyncClient(timeout=15.0) as client:
        with qr_path.open("rb") as f:
            resp = await client.post(
                url,
                headers={"Authorization": f"Bearer {token}"},
                data={"messaging_product": "whatsapp", "type": "image/jpeg"},
                files={"file": ("phonepe-qr.jpg", f, "image/jpeg")},
            )
        if resp.is_success:
            return resp.json().get("id")
    return None


async def send_whatsapp_message(
    db: Session,
    gym: Gym,
    recipient_role: str,
    recipient_name: str,
    recipient_phone: str,
    message_type: str,
    body: str,
    attach_qr: bool = False,
    member: Optional[Member] = None,
    enforce_daily_idempotency: bool = False,
) -> dict:
    """
    Routes WhatsApp messages strictly:
      - OWNER -> OWNER_WHATSAPP_NUMBER (Daily Hisaab)
      - MEMBER / LEAD -> target phone + /public/assets/phonepe-qr.jpg
    Supports WHATSAPP_MODE=SANDBOX (logs in outbox) vs WHATSAPP_MODE=LIVE (Meta Graph v21.0).
    """
    normalized_phone = normalize_indian_phone(recipient_phone)
    today_local = get_local_date(gym.timezone)

    if enforce_daily_idempotency and member and member.last_reminder_date == today_local:
        return {
            "ok": True,
            "skipped": True,
            "reason": f"Reminder already sent today ({today_local}) to {member.full_name}",
        }

    mode = os.getenv("WHATSAPP_MODE", "SANDBOX").upper()
    token = os.getenv("WHATSAPP_TOKEN") or os.getenv("WHATSAPP_ACCESS_TOKEN", "")
    phone_id = (
        os.getenv("WHATSAPP_PHONE_ID")
        or os.getenv("WHATSAPP_PHONE_NUMBER_ID")
        or gym.whatsapp_phone_number_id
        or ""
    )

    payload: dict
    meta_msg_id: Optional[str] = None
    status = "SIMULATED"

    if mode == "LIVE" and token and phone_id and not token.startswith("EAAG_your"):
        media_id = await _upload_qr_media_to_meta(phone_id, token) if attach_qr else None
        if media_id:
            payload = {
                "messaging_product": "whatsapp",
                "to": normalized_phone,
                "type": "image",
                "image": {"id": media_id, "caption": body},
            }
        else:
            payload = {
                "messaging_product": "whatsapp",
                "to": normalized_phone,
                "type": "text",
                "text": {"body": body},
            }

        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(
                f"https://graph.facebook.com/v21.0/{phone_id}/messages",
                headers={
                    "Authorization": f"Bearer {token}",
                    "Content-Type": "application/json",
                },
                json=payload,
            )
        if resp.is_success:
            status = "SENT_LIVE"
            msgs = resp.json().get("messages") or []
            meta_msg_id = msgs[0].get("id") if msgs else None
        else:
            status = f"LIVE_ERROR_{resp.status_code}"
    else:
        payload = {
            "messaging_product": "whatsapp",
            "to": normalized_phone,
            "type": "image" if attach_qr else "text",
            **(
                {"image": {"link": QR_MEDIA_REL_PATH, "caption": body}}
                if attach_qr
                else {"text": {"body": body}}
            ),
        }

    log = WhatsAppOutboxLog(
        gym_id=gym.id,
        recipient_role=recipient_role,
        recipient_name=recipient_name,
        recipient_phone=normalized_phone,
        message_type=message_type,
        body=body,
        media_url=QR_MEDIA_REL_PATH if attach_qr else None,
        delivery_mode=mode,
        status=status,
        meta_message_id=meta_msg_id,
        payload_json=payload,
    )
    db.add(log)
    if member and message_type in {"EXPIRY_REMINDER", "DUE_REMINDER"}:
        member.last_reminder_date = today_local
    db.commit()

    return {
        "ok": True,
        "skipped": False,
        "log_id": log.id,
        "mode": mode,
        "status": status,
        "to": normalized_phone,
        "media_url": log.media_url,
        "payload": payload,
    }
