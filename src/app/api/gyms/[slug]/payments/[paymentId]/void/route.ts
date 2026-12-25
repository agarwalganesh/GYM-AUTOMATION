import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getGymBySlug, voidOrRefundPayment } from "@/lib/store";

const voidSchema = z.object({
  newStatus: z.enum(["VOIDED", "REFUNDED"]),
  reason: z.string().min(5, "Mandatory reason (min 5 chars) required"),
  actorRole: z.enum(["SUPER_ADMIN", "GYM_OWNER", "GYM_STAFF"]).default("GYM_STAFF"),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string; paymentId: string }> }
) {
  try {
    const { slug, paymentId } = await params;
    const gym = getGymBySlug(slug);
    if (!gym) return NextResponse.json({ error: "Gym not found" }, { status: 404 });

    const json = await req.json();
    const parsed = voidSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid void payload" },
        { status: 400 }
      );
    }

    const payment = voidOrRefundPayment({
      gymId: gym.id,
      paymentId,
      actorRole: parsed.data.actorRole,
      newStatus: parsed.data.newStatus,
      reason: parsed.data.reason,
    });

    return NextResponse.json({ payment });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Void/refund failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
