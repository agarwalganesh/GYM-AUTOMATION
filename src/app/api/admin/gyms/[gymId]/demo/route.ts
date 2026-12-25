import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { resetDemoData, seedDemoDataForGym } from "@/lib/store";

const actionSchema = z.object({
  action: z.enum(["RESET", "SEED"]),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ gymId: string }> }
) {
  try {
    const { gymId } = await params;
    const body = await req.json();
    const parsed = actionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid action" }, { status: 400 });
    }

    const result =
      parsed.data.action === "RESET"
        ? resetDemoData(gymId)
        : seedDemoDataForGym(gymId);

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Demo action failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
