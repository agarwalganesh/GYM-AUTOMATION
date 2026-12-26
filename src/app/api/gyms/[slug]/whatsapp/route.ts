import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  getWhatsAppOutbox,
  sendCustomWhatsAppMessage,
  sendMemberQrReminder,
  sendMorningBriefingNote,
  setWhatsAppMode,
} from "@/lib/store";

const actionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("SEND_QR_REMINDER"),
    memberId: z.string().uuid(),
    enforceIdempotency: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("SEND_CUSTOM"),
    recipientRole: z.enum(["OWNER", "MEMBER", "LEAD"]),
    toPhone: z.string().min(10).max(20),
    recipientName: z.string().min(1).max(120),
    body: z.string().min(1).max(2000),
    attachQr: z.boolean().optional(),
  }),
  z.object({
    action: z.literal("TEST_MORNING_BRIEFING"),
  }),
  z.object({
    action: z.literal("SET_MODE"),
    mode: z.enum(["SANDBOX", "LIVE"]),
  }),
]);

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const outbox = getWhatsAppOutbox(slug);
  if (!outbox) {
    return NextResponse.json({ error: "Gym not found" }, { status: 404 });
  }
  return NextResponse.json(outbox);
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const json = await req.json();
    const parsed = actionSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid request" },
        { status: 400 }
      );
    }

    if (parsed.data.action === "SET_MODE") {
      const mode = setWhatsAppMode(parsed.data.mode);
      return NextResponse.json({ ok: true, whatsappMode: mode });
    }

    if (parsed.data.action === "TEST_MORNING_BRIEFING") {
      const result = await sendMorningBriefingNote(slug);
      return NextResponse.json(result);
    }

    if (parsed.data.action === "SEND_CUSTOM") {
      const result = await sendCustomWhatsAppMessage({
        slug,
        recipientRole: parsed.data.recipientRole,
        toPhone: parsed.data.toPhone,
        recipientName: parsed.data.recipientName,
        body: parsed.data.body,
        attachQr: parsed.data.attachQr,
      });
      return NextResponse.json(result);
    }

    const result = await sendMemberQrReminder({
      slug,
      memberId: parsed.data.memberId,
      enforceIdempotency: parsed.data.enforceIdempotency,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "WhatsApp send failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
