"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Bot, CheckCircle2, Image as ImageIcon, Shield } from "lucide-react";
import type { Gym, WhatsAppMessage } from "@/types/domain";
import { MobileNav } from "@/components/gym/MobileNav";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";

type RoleFilter = "ALL" | "OWNER" | "MEMBER" | "LEAD";

export default function WhatsAppLogsPage() {
  const [gym, setGym] = useState<Gym | null>(null);
  const [mode, setMode] = useState<"SANDBOX" | "LIVE">("SANDBOX");
  const [logs, setLogs] = useState<WhatsAppMessage[]>([]);
  const [filter, setFilter] = useState<RoleFilter>("ALL");

  const loadLogs = useCallback(async () => {
    const res = await fetch("/api/gyms/iron-pulse-fitness/whatsapp", {
      cache: "no-store",
    });
    if (res.ok) {
      const data = (await res.json()) as {
        gym: Gym;
        whatsappMode: "SANDBOX" | "LIVE";
        logs: WhatsAppMessage[];
      };
      setGym(data.gym);
      setMode(data.whatsappMode);
      setLogs(data.logs);
    }
  }, []);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  async function switchMode(next: "SANDBOX" | "LIVE") {
    await fetch("/api/gyms/iron-pulse-fitness/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "SET_MODE", mode: next }),
    });
    setMode(next);
    await loadLogs();
  }

  const filtered = logs.filter((l) => {
    if (filter === "ALL") return true;
    return l.recipientRole === filter;
  });

  return (
    <div className="min-h-screen pb-24">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#06070a]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Link href="/" className="rounded-lg p-1 text-zinc-400 hover:bg-white/10">
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-base font-bold">
                WhatsApp Outbox &amp; Webhook Inspector
              </h1>
              <p className="text-xs text-zinc-400">
                Strict Routing: Owner ({gym?.ownerPhone}) vs Members/Leads + PhonePe QR
              </p>
            </div>
          </div>

          <div className="inline-flex rounded-xl border border-white/10 bg-zinc-900 p-0.5 text-xs">
            <button
              onClick={() => switchMode("SANDBOX")}
              className={`rounded-lg px-2.5 py-1 font-semibold ${
                mode === "SANDBOX" ? "bg-emerald-600 text-white" : "text-zinc-400"
              }`}
            >
              SANDBOX
            </button>
            <button
              onClick={() => switchMode("LIVE")}
              className={`rounded-lg px-2.5 py-1 font-semibold ${
                mode === "LIVE" ? "bg-red-600 text-white" : "text-zinc-400"
              }`}
            >
              LIVE
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-4 px-4 py-4">
        {/* Routing Summary Cards */}
        <div className="grid grid-cols-2 gap-3">
          <Card className="border-amber-500/20">
            <CardContent className="p-3 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-amber-300">
                <Shield className="h-3.5 w-3.5" /> Owner Hisaab Target
              </div>
              <div className="mt-1 font-mono text-sm font-bold text-white">
                {gym?.ownerPhone ?? "+919826000001"}
              </div>
              <div className="text-[11px] text-zinc-400">
                Exclusively receives 9:00 PM IST Daily Hisaab
              </div>
            </CardContent>
          </Card>

          <Card className="border-purple-500/25">
            <CardContent className="flex items-center gap-2.5 p-3 text-xs">
              <img
                src="/assets/phonepe-qr.jpg"
                alt="PhonePe QR"
                className="h-16 w-10 rounded bg-black object-contain"
              />
              <div>
                <div className="font-semibold text-purple-300">
                  Member/Lead Media
                </div>
                <div className="text-[11px] text-zinc-300">
                  <code>/assets/phonepe-qr.jpg</code>
                </div>
                <div className="text-[10px] text-zinc-400">GANESH AGARWAL</div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Filter Tabs */}
        <div className="flex gap-1.5 overflow-x-auto">
          {(["ALL", "OWNER", "MEMBER", "LEAD"] as RoleFilter[]).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                filter === tab
                  ? "border-orange-500 bg-orange-500 text-white"
                  : "border-white/10 bg-zinc-900 text-zinc-400"
              }`}
            >
              {tab === "ALL"
                ? `All (${logs.length})`
                : tab === "OWNER"
                  ? "Owner (9 PM Hisaab)"
                  : tab === "MEMBER"
                    ? "Members (QR Reminders)"
                    : "Leads (Auto-Reply)"}
            </button>
          ))}
        </div>

        {/* Outbox Messages */}
        <div className="space-y-3">
          {filtered.map((m) => (
            <Card key={m.id}>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bot className="h-4 w-4 text-emerald-400" />
                    <span className="text-sm font-semibold">
                      {m.recipientName ?? m.phone}
                    </span>
                    <code className="text-xs text-zinc-400">{m.phone}</code>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge
                      variant={
                        m.recipientRole === "OWNER"
                          ? "warning"
                          : m.recipientRole === "LEAD"
                            ? "default"
                            : "success"
                      }
                    >
                      {m.recipientRole ?? m.direction}
                    </Badge>
                    <Badge variant="muted">
                      {m.deliveryMode ?? "SANDBOX"} • {m.deliveryStatus}
                    </Badge>
                  </div>
                </div>
              </CardHeader>
              <CardContent className="space-y-2.5 text-xs">
                <div className="whitespace-pre-line rounded-xl bg-zinc-950/70 p-3 text-zinc-200">
                  {m.body}
                </div>

                {m.mediaUrl && (
                  <div className="flex items-center gap-3 rounded-xl border border-purple-500/25 bg-purple-950/20 p-2.5">
                    <img
                      src={m.mediaUrl}
                      alt="PhonePe QR Attachment"
                      className="h-20 w-12 rounded-lg bg-black object-contain"
                    />
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-1 font-semibold text-purple-300">
                        <ImageIcon className="h-3.5 w-3.5" /> Attached PhonePe QR
                        Image
                      </div>
                      <div className="text-[11px] text-zinc-400">
                        {m.mediaUrl} • Merchant: GANESH AGARWAL
                      </div>
                    </div>
                  </div>
                )}

                {m.payloadJson && (
                  <details className="rounded-lg border border-white/10 bg-zinc-950/50 p-2">
                    <summary className="cursor-pointer text-[11px] font-medium text-zinc-400">
                      Inspect Meta Cloud API v21.0 Payload
                    </summary>
                    <pre className="mt-2 overflow-x-auto text-[10px] text-emerald-300">
                      {JSON.stringify(m.payloadJson, null, 2)}
                    </pre>
                  </details>
                )}

                <div className="flex items-center justify-between text-[11px] text-zinc-500">
                  <span>{m.reminderStage ?? m.messageType}</span>
                  <span className="flex items-center gap-1">
                    <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                    {new Date(m.createdAt).toLocaleString("en-IN")}
                  </span>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </main>

      <MobileNav slug="iron-pulse-fitness" />
    </div>
  );
}
