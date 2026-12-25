import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import {
  enrollMember,
  getGymBySlug,
  getGymMembers,
  getGymPlans,
} from "@/lib/store";

const enrollSchema = z.object({
  fullName: z.string().min(2).max(100),
  phone: z.string().regex(/^\+[1-9][0-9]{7,14}$/, "Use E.164 format e.g. +919826012345"),
  planId: z.string().uuid(),
  joiningFeePaise: z.number().int().min(0).optional(),
  gstMode: z.enum(["NONE", "INCLUSIVE", "EXCLUSIVE"]).optional(),
  paidNowPaise: z.number().int().min(0),
  paymentMethod: z.enum(["CASH", "UPI_MANUAL", "RAZORPAY"]),
  utrNumber: z.string().optional(),
  promisedDueDate: z.string().optional(),
  emergencyContactName: z.string().optional(),
  emergencyContactPhone: z.string().optional(),
});

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const gym = getGymBySlug(slug);
  if (!gym) {
    return NextResponse.json({ error: "Gym not found" }, { status: 404 });
  }
  return NextResponse.json({
    gym,
    members: getGymMembers(gym.id),
    plans: getGymPlans(gym.id),
  });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const gym = getGymBySlug(slug);
    if (!gym) {
      return NextResponse.json({ error: "Gym not found" }, { status: 404 });
    }

    const json = await req.json();
    const parsed = enrollSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid member payload" },
        { status: 400 }
      );
    }

    const result = enrollMember({
      gymId: gym.id,
      ...parsed.data,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Enrollment failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
