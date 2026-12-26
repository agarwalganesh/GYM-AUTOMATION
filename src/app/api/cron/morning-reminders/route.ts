import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getLocalDateString } from "@/lib/dates";
import { dispatchWhatsAppMessage } from "@/lib/whatsapp";
import {
  getActiveGymsFromSupabase,
  getDueMembersForMorningCron,
  isPersistentStoreEnabled,
  logWhatsAppMessageInSupabase,
  markMemberRemindedInSupabase,
} from "@/lib/supabaseStore";
import { getStore, sendMemberQrReminder } from "@/lib/store";

function isAuthorizedCron(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || secret.includes("replace-with")) {
    return process.env.NODE_ENV !== "production";
  }
  const auth = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(auth, "utf8");
  const b = Buffer.from(expected, "utf8");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/**
 * Automated 9:00 AM IST (30 3 * * * UTC) Cron:
 * Scans active gyms for members expiring in [3, 0] days (Asia/Kolkata),
 * whatsapp_opt_in = true, and last_reminder_date != today.
 */
export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: "Unauthorized cron request" }, { status: 401 });
  }

  let sentCount = 0;
  let skippedCount = 0;

  if (isPersistentStoreEnabled()) {
    const gyms = await getActiveGymsFromSupabase();

    for (const gym of gyms) {
      const todayLocal = getLocalDateString(new Date(), gym.timezone);
      const dueMembers = await getDueMembersForMorningCron(gym, todayLocal);

      for (let i = 0; i < dueMembers.length; i++) {
        const m = dueMembers[i];
        const body = `Namaste *${m.full_name}*! Your *${gym.name}* membership ${
          m.daysLeft === 0 ? "expires TODAY" : `expires in ${m.daysLeft} day(s) (${m.plan_end_date})`
        }.\n\n📲 Pay via the attached *PhonePe QR* to renew immediately!`;

        // Jittered pacing to respect Meta WhatsApp Cloud API throughput
        if (i > 0) {
          await new Promise((r) => setTimeout(r, 250 + Math.floor(Math.random() * 350)));
        }

        const res = await dispatchWhatsAppMessage({
          toPhone: m.phone,
          body,
          useTemplate: false,
          gymCredits: gym.waApiCredits,
          mediaUrl: "/assets/phonepe-qr.jpg",
        });

        await logWhatsAppMessageInSupabase({
          gymId: gym.id,
          memberId: m.id,
          phone: m.phone,
          direction: "OUTBOUND",
          messageType: "IMAGE",
          body,
          metaMessageId: res.metaMessageId,
          deliveryStatus: res.status,
          reminderStage: m.daysLeft === 0 ? "T_0" : "T_3",
        });

        await markMemberRemindedInSupabase(m.id, todayLocal);
        sentCount += 1;
      }
    }

    return NextResponse.json({
      ok: true,
      source: "supabase",
      sentCount,
      skippedCount,
    });
  }

  // Graceful fallback to seeded demo store when Supabase env vars are absent
  const store = getStore();
  const ownerNotes: Array<{ gymSlug: string; to: string; body: string }> = [];

  for (const gym of store.gyms) {
    const todayLocal = getLocalDateString(new Date(), gym.timezone);
    const gymMembers = store.members.filter((m) => m.gymId === gym.id);
    const activeCount = gymMembers.filter(
      (m) => m.status === "ACTIVE" || m.status === "EXPIRING_SOON"
    ).length;

    const expiringSoonMembers = gymMembers.filter((m) => {
      if ((m.status !== "ACTIVE" && m.status !== "EXPIRING_SOON") || !m.planEndDate) {
        return false;
      }
      const daysLeft = Math.round(
        (Date.parse(`${m.planEndDate}T00:00:00Z`) - Date.parse(`${todayLocal}T00:00:00Z`)) /
          86_400_000
      );
      return daysLeft >= 0 && daysLeft <= 3;
    });

    // Also include pending Baaki members whose promised due date is within 3 days or overdue
    const baakiDueMembers = gymMembers.filter((m) => {
      if (m.stillDuePaise <= 0) return false;
      if (!m.promisedDueDate) return true;
      const daysLeft = Math.round(
        (Date.parse(`${m.promisedDueDate}T00:00:00Z`) - Date.parse(`${todayLocal}T00:00:00Z`)) /
          86_400_000
      );
      return daysLeft <= 3;
    });

    const reminderTargetIds = new Set<string>([
      ...expiringSoonMembers.map((m) => m.id),
      ...baakiDueMembers.map((m) => m.id),
    ]);

    for (const memberId of reminderTargetIds) {
      const r = await sendMemberQrReminder({
        slug: gym.slug,
        memberId,
        enforceIdempotency: true,
      });
      if (r.skipped) {
        skippedCount += 1;
      } else {
        sentCount += 1;
      }
    }

    const totalBaakiPaise = baakiDueMembers.reduce((s, m) => s + m.stillDuePaise, 0);
    const morningNote = [
      `🌅 *9:00 AM Morning Briefing — ${gym.name}* (${todayLocal})`,
      `_(Owner Personal Note — You only)_`,
      ``,
      `✅ *Active Members:* ${activeCount}`,
      `⏳ *Expiring Soon (≤3 days):* ${expiringSoonMembers.length}`,
      `🧾 *Pending Baaki:* ₹${(totalBaakiPaise / 100).toLocaleString("en-IN")} (${baakiDueMembers.length} members)`,
      `📲 *3-Day Ultimatum Reminders Sent:* ${sentCount}`,
      ``,
      `Good morning! Sab automated hai. 💪`,
    ].join("\n");

    store.whatsappMessages.push({
      id: crypto.randomUUID(),
      gymId: gym.id,
      phone: gym.ownerPhone,
      recipientRole: "OWNER",
      recipientName: `${gym.ownerName} (You)`,
      direction: "OUTBOUND",
      messageType: "TEXT",
      body: morningNote,
      mediaUrl: null,
      deliveryMode: store.whatsappMode,
      deliveryStatus: store.whatsappMode === "LIVE" ? "SENT" : "SIMULATED",
      reminderStage: "MORNING_PERSONAL_NOTE",
      payloadJson: {
        messaging_product: "whatsapp",
        to: gym.ownerPhone.replace(/[^\d]/g, ""),
        type: "text",
        text: { body: morningNote },
      },
      createdAt: new Date().toISOString(),
    });

    ownerNotes.push({ gymSlug: gym.slug, to: gym.ownerPhone, body: morningNote });
  }

  return NextResponse.json({
    ok: true,
    source: "demo_store",
    sentCount,
    skippedCount,
    ownerNotes,
  });
}

export async function POST(req: NextRequest) {
  return GET(req);
}
