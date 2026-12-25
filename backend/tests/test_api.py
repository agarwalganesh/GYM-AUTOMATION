from datetime import date
import hashlib
import hmac
import json
import os
import sys
from pathlib import Path

os.environ["DATABASE_URL"] = "sqlite:///./test_vyayamos.db"
os.environ["N8N_INTERNAL_API_KEY"] = "test_n8n_key"

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi.testclient import TestClient
from app.database import Base, engine
from app.main import app
from app.utils import add_calendar_months, normalize_indian_phone


def setup_module():
    Base.metadata.drop_all(bind=engine)
    Base.metadata.create_all(bind=engine)


def teardown_module():
    Base.metadata.drop_all(bind=engine)
    engine.dispose()
    db_file = Path("test_vyayamos.db")
    if db_file.exists():
        db_file.unlink()


client = TestClient(app)


def test_calendar_math_and_phone_normalization():
    assert add_calendar_months(date(2026, 1, 31), 1) == date(2026, 2, 28)
    assert add_calendar_months(date(2024, 1, 31), 1) == date(2024, 2, 29)
    assert normalize_indian_phone("9826012345") == "919826012345"
    assert normalize_indian_phone("+91 98260-12345") == "919826012345"


def test_full_hybrid_gym_lifecycle_and_edge_cases():
    # 1. Provision gym
    prov = client.post(
        "/api/v1/gyms/provision",
        json={
            "name": "Iron Temple Indore",
            "slug": "iron-temple-indore",
            "owner_name": "Rajveer",
            "owner_phone": "9826000001",
            "razorpay_webhook_secret": "rzp_secret_12345",
        },
    )
    assert prov.status_code == 201
    monthly_plan = prov.json()["plans"][0]
    total_fee = monthly_plan["base_fee_paise"] + monthly_plan["joining_fee_paise"]

    # 2. Register member with partial Udhaar (expiry NOT extended without grace_approved)
    reg = client.post(
        "/api/v1/public/iron-temple-indore/register",
        json={
            "full_name": "Aarav Sharma",
            "phone": "9826011001",
            "plan_id": monthly_plan["id"],
            "upfront_paid_paise": 100_000,
            "payment_mode": "UPI_MANUAL",
            "external_ref_id": "412345678901",
            "grace_approved": False,
        },
    )
    assert reg.status_code == 201
    reg_data = reg.json()
    assert reg_data["normalized_phone"] == "919826011001"
    assert reg_data["due_amount_paise"] == total_fee - 100_000
    assert reg_data["expiry_date"] is None

    # 3. Anti-fraud: Duplicate 12-digit UTR rejected
    dup_upi = client.post(
        "/api/v1/gyms/iron-temple-indore/payments/manual-upi",
        json={
            "member_id": reg_data["member_id"],
            "amount_paise": 20_000,
            "utr_number": "412345678901",
        },
    )
    assert dup_upi.status_code == 409

    # 4. Razorpay webhook HMAC verification + idempotency + expiry activation on full balance
    rzp_payload = {
        "event": "payment.captured",
        "payload": {
            "payment": {
                "entity": {
                    "id": "pay_rzp_live_001",
                    "amount": reg_data["due_amount_paise"],
                    "notes": {
                        "member_id": reg_data["member_id"],
                        "plan_id": monthly_plan["id"],
                    },
                }
            }
        },
    }
    raw_bytes = json.dumps(rzp_payload).encode("utf-8")
    sig = hmac.new(b"rzp_secret_12345", raw_bytes, hashlib.sha256).hexdigest()

    # Invalid sig rejected
    bad_wh = client.post(
        "/api/v1/webhooks/razorpay/iron-temple-indore",
        content=raw_bytes,
        headers={"X-Razorpay-Signature": "bad", "Content-Type": "application/json"},
    )
    assert bad_wh.status_code == 401

    ok_wh = client.post(
        "/api/v1/webhooks/razorpay/iron-temple-indore",
        content=raw_bytes,
        headers={"X-Razorpay-Signature": sig, "Content-Type": "application/json"},
    )
    assert ok_wh.status_code == 200
    assert ok_wh.json()["duplicate"] is False
    assert ok_wh.json()["due_amount_paise"] == 0
    assert ok_wh.json()["expiry_date"] is not None

    # Duplicate webhook retry safely ignored
    retry_wh = client.post(
        "/api/v1/webhooks/razorpay/iron-temple-indore",
        content=raw_bytes,
        headers={"X-Razorpay-Signature": sig, "Content-Type": "application/json"},
    )
    assert retry_wh.status_code == 200
    assert retry_wh.json()["duplicate"] is True

    # 5. Offline QR check-in idempotency
    evt_id = "offline-uuid-001"
    c1 = client.post(
        "/api/v1/public/iron-temple-indore/checkin",
        json={"phone_or_code": "9826011001", "client_event_id": evt_id},
    )
    c2 = client.post(
        "/api/v1/public/iron-temple-indore/checkin",
        json={"phone_or_code": "9826011001", "client_event_id": evt_id},
    )
    assert c1.status_code == 200 and c1.json()["duplicate"] is False
    assert c2.status_code == 200 and c2.json()["duplicate"] is True

    # 6. Freeze / Unfreeze
    frz = client.post(
        f"/api/v1/gyms/iron-temple-indore/members/{reg_data['member_id']}/freeze",
        json={"actor": "Rajveer", "reason": "Travel"},
    )
    assert frz.status_code == 200
    unfrz = client.post(
        f"/api/v1/gyms/iron-temple-indore/members/{reg_data['member_id']}/unfreeze",
        json={"actor": "Rajveer", "reason": "Back"},
    )
    assert unfrz.status_code == 200

    # 7. n8n internal security + daily summary
    unauth = client.get("/api/v1/internal/n8n/daily-summary")
    assert unauth.status_code == 401
    summary = client.get(
        "/api/v1/internal/n8n/daily-summary",
        headers={"X-Internal-API-Key": "test_n8n_key"},
    )
    assert summary.status_code == 200
    assert summary.json()[0]["total_collected_paise"] == total_fee
    assert summary.json()[0]["checkins_count"] == 1


def test_dummy_seed_and_whatsapp_routing():
    from app.database import SessionLocal
    from app.models import Member
    from app.seed import seed_dummy_gym

    db = SessionLocal()
    try:
        gym = seed_dummy_gym(db, force_reset=True)
        members = db.query(Member).filter(Member.gym_id == gym.id).all()
        assert len(members) == 12
        assert gym.owner_name == "Ganesh Agarwal"

        target_member = next(m for m in members if m.due_amount_paise > 0)
        res = client.post(
            f"/api/v1/webhooks/whatsapp/{gym.slug}/send-qr-reminder",
            json={"member_id": target_member.id, "enforce_idempotency": True},
        )
        assert res.status_code == 200
        assert res.json()["media_url"] == "/assets/phonepe-qr.jpg"
        assert res.json()["to"] == target_member.phone

        # Second call same day with enforce_idempotency=True must skip
        dup = client.post(
            f"/api/v1/webhooks/whatsapp/{gym.slug}/send-qr-reminder",
            json={"member_id": target_member.id, "enforce_idempotency": True},
        )
        assert dup.status_code == 200
        assert dup.json()["skipped"] is True

        outbox = client.get(f"/api/v1/webhooks/whatsapp/{gym.slug}/outbox")
        assert outbox.status_code == 200
        assert len(outbox.json()["logs"]) >= 2
    finally:
        db.close()
