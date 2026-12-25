import { NextRequest, NextResponse } from "next/server";
import { runExpiryRemindersJob } from "@/lib/store";

export async function POST(req: NextRequest) {
  const cronSecret = process.env.CRON_SECRET;
  const authHeader = req.headers.get("authorization");

  if (
    cronSecret &&
    !cronSecret.includes("replace-with") &&
    authHeader !== `Bearer ${cronSecret}`
  ) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const result = await runExpiryRemindersJob();
  return NextResponse.json({ ok: true, ...result });
}
