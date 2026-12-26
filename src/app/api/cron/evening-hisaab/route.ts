import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { getLocalDateString } from "@/lib/dates";
import { dispatchWhatsAppMessage, formatDailyHisaabMessage } from "@/lib/whatsapp";
import {
  getActiveGymsFromSupabase,
  getDailyHisaabFromSupabase,
  isPersistentStoreEnabled,
  logWhatsAppMessageInSupabase,
} from "@/lib/supabaseStore";
import { runDailySummaryJob } from "@/lib/store";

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
 * Automated 9:00 PM IST (30 15 * * * UTC) Cron:
 * Aggregates each gym's Asia/Kolkata daily collections (Cash/UPI/Razorpay),
 * pending baaki, check-ins, and new leads -> sends directly to owner WhatsApp.
 */
export async function GET(req: NextRequest) {
  if (!isAuthorizedCron(req)) {
    return NextResponse.json({ error: "Unauthorized cron request" }, { status: 401 });
  }

  if (isPersistentStoreEnabled()) {
    const gyms = await getActiveGymsFromSupabase();
    const previews: Array<{ gymSlug: string; to: string; status: string }> = [];

    for (const gym of gyms) {
      const todayLocal = getLocalDateString(new Date(), gym.timezone);
      const stats = await getDailyHisaabFromSupabase(gym, todayLocal);
      if (!stats || !stats.ownerPhone) continue;

      const body = formatDailyHisaabMessage({
        gymName: stats.gymName,
        localDate: stats.localDate,
        cashPaise: stats.cashPaise,
        upiPaise: stats.upiPaise,
        razorpayPaise: stats.razorpayPaise,
        pendingBaakiPaise: stats.pendingBaakiPaise,
        newLeadsCount: stats.newLeadsCount,
        checkInsCount: stats.checkInsCount,
      });

      const res = await dispatchWhatsAppMessage({
        toPhone: stats.ownerPhone,
        body,
        useTemplate: false,
        gymCredits: gym.waApiCredits,
      });

      await logWhatsAppMessageInSupabase({
        gymId: gym.id,
        phone: stats.ownerPhone,
        direction: "OUTBOUND",
        messageType: "TEXT",
        body,
        metaMessageId: res.metaMessageId,
        deliveryStatus: res.status,
        reminderStage: "DAILY_HISAAB",
      });

      previews.push({
        gymSlug: gym.slug,
        to: stats.ownerPhone,
        status: res.status,
      });
    }

    return NextResponse.json({
      ok: true,
      source: "supabase",
      summariesSent: previews.length,
      previews,
    });
  }

  const demoResult = await runDailySummaryJob(true);
  return NextResponse.json({
    ok: true,
    source: "demo_store",
    ...demoResult,
  });
}

export async function POST(req: NextRequest) {
  return GET(req);
}
