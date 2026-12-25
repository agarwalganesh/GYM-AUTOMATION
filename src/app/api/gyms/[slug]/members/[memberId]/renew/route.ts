import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getGymBySlug, renewMemberPlan } from "@/lib/store";

const renewSchema = z.object({
  planId: z.string().uuid(),
  paidNowPaise: z.number().int().min(0),
  paymentMethod: z.enum(["CASH", "UPI_MANUAL", "RAZORPAY"]),
  utrNumber: z.string().optional(),
  backdate: z.boolean().optional(),
  promisedDueDate: z.string().optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string; memberId: string }> }
) {
  try {
    const { slug, memberId } = await params;
    const gym = getGymBySlug(slug);
    if (!gym) return NextResponse.json({ error: "Gym not found" }, { status: 404 });

    const json = await req.json();
    const parsed = renewSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid renewal request" },
        { status: 400 }
      );
    }

    const result = renewMemberPlan({
      gymId: gym.id,
      memberId,
      ...parsed.data,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Renewal failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
