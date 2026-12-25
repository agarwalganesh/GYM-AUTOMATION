import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { listGyms, provisionGym } from "@/lib/store";

const provisionGymSchema = z.object({
  name: z.string().min(2).max(100),
  desiredSlug: z.string().min(3).max(64),
  city: z.string().min(2).max(60),
  country: z.string().min(2).max(60).default("India"),
  fullAddress: z.string().min(5).max(300),
  ownerName: z.string().min(2).max(100),
  ownerPhone: z
    .string()
    .regex(/^\+[1-9][0-9]{7,14}$/, "Phone must include country code, e.g. +919826000001"),
  ownerEmail: z.string().email().optional().or(z.literal("")),
  initialPassword: z.string().min(8).max(72).optional(),
  gstin: z
    .string()
    .regex(
      /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/,
      "Invalid 15-character Indian GSTIN"
    )
    .optional()
    .or(z.literal("")),
  upiId: z.string().optional().or(z.literal("")),
  brandColor: z.string().optional().or(z.literal("")),
  tagline: z.string().optional().or(z.literal("")),
  isDemoMode: z.boolean().default(true),
});

export async function GET() {
  return NextResponse.json({ gyms: listGyms() });
}

export async function POST(req: NextRequest) {
  try {
    const json = await req.json();
    const parsed = provisionGymSchema.safeParse(json);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message ?? "Invalid payload" },
        { status: 400 }
      );
    }

    const { gym, plans } = provisionGym({
      name: parsed.data.name,
      desiredSlug: parsed.data.desiredSlug,
      city: parsed.data.city,
      country: parsed.data.country,
      fullAddress: parsed.data.fullAddress,
      ownerName: parsed.data.ownerName,
      ownerPhone: parsed.data.ownerPhone,
      ownerEmail: parsed.data.ownerEmail || undefined,
      gstin: parsed.data.gstin || undefined,
      upiId: parsed.data.upiId || undefined,
      brandColor: parsed.data.brandColor || undefined,
      tagline: parsed.data.tagline || undefined,
      isDemoMode: parsed.data.isDemoMode,
    });

    return NextResponse.json(
      {
        gym,
        plansCount: plans.length,
        dashboardUrl: `/g/${gym.slug}/dashboard`,
        checkinUrl: `/g/${gym.slug}/checkin`,
      },
      { status: 201 }
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to provision gym";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
