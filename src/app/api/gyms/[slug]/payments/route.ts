import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  collectMemberDuePayment,
  generateMemberPaymentLink,
  getGymBySlug,
  getGymMembers,
  getGymPayments,
} from "@/lib/store";
import { buildUpiDeepLink } from "@/lib/upi";

const collectSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("MANUAL_VERIFY"),
    memberId: z.string().uuid(),
    amountPaise: z.number().int().positive(),
    method: z.enum(["CASH", "UPI_MANUAL"]),
    utrNumber: z.string().optional(),
  }),
  z.object({
    mode: z.literal("RAZORPAY_LINK"),
    memberId: z.string().uuid(),
    planId: z.string().uuid().optional(),
  }),
]);

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const gym = getGymBySlug(slug);
  if (!gym) return NextResponse.json({ error: "Gym not found" }, { status: 404 });

  const payments = getGymPayments(gym.id);
  const dueMembers = getGymMembers(gym.id).filter((m) => m.stillDuePaise > 0);

  return NextResponse.json({
    gym,
    payments,
    dueMembers,
    sampleUpiUri: gym.upiId
      ? buildUpiDeepLink({
          upiId: gym.upiId,
          payeeName: gym.upiPayeeName ?? gym.name,
          amountPaise: 100_000,
          transactionNote: `${gym.name} Fees`,
        })
      : null,
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const gym = getGymBySlug(slug);
    if (!gym) return NextResponse.json({ error: "Gym not found" }, { status: 404 });

    const json = await req.json();
    const parsed = collectSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payment payload" },
        { status: 400 }
      );
    }

    if (parsed.data.mode === "RAZORPAY_LINK") {
      const link = await generateMemberPaymentLink({
        gymId: gym.id,
        memberId: parsed.data.memberId,
        planId: parsed.data.planId,
      });
      return NextResponse.json(link, { status: 201 });
    }

    const payment = collectMemberDuePayment({
      gymId: gym.id,
      memberId: parsed.data.memberId,
      amountPaise: parsed.data.amountPaise,
      method: parsed.data.method,
      utrNumber: parsed.data.utrNumber,
    });
    return NextResponse.json({ payment }, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Payment recording failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
