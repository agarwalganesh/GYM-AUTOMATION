import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getGymBySlug, recordQrCheckIn } from "@/lib/store";

const checkinSchema = z.object({
  phoneOrPin: z.string().min(4).max(20),
  clientEventId: z.string().uuid().optional(),
  source: z.enum(["QR_KIOSK", "STAFF_SCAN", "OFFLINE_SYNC"]).optional(),
});

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const gym = getGymBySlug(slug);
  if (!gym) return NextResponse.json({ error: "Gym not found" }, { status: 404 });
  return NextResponse.json({ gym });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const json = await req.json();
    const parsed = checkinSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Enter valid phone or 4-digit PIN" },
        { status: 400 }
      );
    }

    const result = recordQrCheckIn({
      slug,
      phoneOrPin: parsed.data.phoneOrPin,
      clientEventId: parsed.data.clientEventId ?? crypto.randomUUID(),
      source: parsed.data.source ?? "QR_KIOSK",
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Check-in failed";
    return NextResponse.json({ error: message }, { status: 404 });
  }
}
