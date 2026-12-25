import { NextResponse } from "next/server";
import { seedDemoDataForGym, getGymBySlug } from "@/lib/store";

export async function POST() {
  const gym = getGymBySlug("iron-pulse-fitness");
  if (!gym) {
    return NextResponse.json({ error: "Demo gym not found" }, { status: 404 });
  }
  const result = seedDemoDataForGym(gym.id);
  return NextResponse.json({ gymSlug: gym.slug, ...result });
}
