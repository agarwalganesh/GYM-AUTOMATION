"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { MessageCircle } from "lucide-react";
import type { DashboardPayload } from "@/types/domain";
import { MobileNav } from "@/components/gym/MobileNav";
import { WhatsAppSimulator } from "@/components/gym/WhatsAppSimulator";
import { Badge } from "@/components/ui/primitives";

export default function WhatsAppBotPage() {
  const { slug } = useParams<{ slug: string }>();
  const [data, setData] = useState<DashboardPayload | null>(null);

  const load = useCallback(async () => {
    const res = await fetch(`/api/gyms/${slug}/dashboard`, { cache: "no-store" });
    if (res.ok) {
      setData((await res.json()) as DashboardPayload);
    }
  }, [slug]);

  useEffect(() => {
    load();
  }, [load]);

  if (!data) {
    return (
      <div className="mx-auto max-w-xl p-6 text-sm text-zinc-400">
        Loading WhatsApp Bot Simulator...
      </div>
    );
  }

  return (
    <div className="min-h-screen pb-24">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#06070a]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <div>
            <div className="flex items-center gap-2">
              <MessageCircle className="h-4 w-4 text-emerald-400" />
              <h1 className="text-base font-bold">WhatsApp Automation Live</h1>
            </div>
            <p className="text-xs text-zinc-400">
              {data.gym.name} • 24/7 Lead Bot &amp; 9 PM Hisaab
            </p>
          </div>
          <Badge variant="success">
            {data.gym.waApiCredits} credits
          </Badge>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 py-4">
        <WhatsAppSimulator
          gym={data.gym}
          initialMessages={data.whatsappHistory}
          onMessageTriggered={load}
        />
      </main>

      <MobileNav slug={slug} />
    </div>
  );
}
