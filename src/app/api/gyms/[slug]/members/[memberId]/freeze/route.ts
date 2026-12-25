import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getGymBySlug, toggleMemberFreeze } from "@/lib/store";

const freezeSchema = z.object({
  action: z.enum(["FREEZE", "UNFREEZE"]),
  freezeDays: z.number().int().positive().max(180).optional(),
  reason: z.string().max(200).optional(),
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
    const parsed = freezeSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid freeze payload" },
        { status: 400 }
      );
    }

    const member = toggleMemberFreeze({
      gymId: gym.id,
      memberId,
      ...parsed.data,
    });
    return NextResponse.json({ member });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Freeze update failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
