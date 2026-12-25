import { NextRequest, NextResponse } from "next/server";
import { getGymDashboard } from "@/lib/store";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const dashboard = getGymDashboard(slug);
  if (!dashboard) {
    return NextResponse.json({ error: "Gym not found" }, { status: 404 });
  }
  return NextResponse.json(dashboard);
}
