"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Bot,
  CheckCheck,
  Image as ImageIcon,
  Paperclip,
  Send,
  Shield,
  Sparkles,
} from "lucide-react";
import type { Gym, Member, WhatsAppMessage } from "@/types/domain";
import { MobileNav } from "@/components/gym/MobileNav";
import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
} from "@/components/ui/primitives";

type RoleFilter = "ALL" | "OWNER" | "MEMBER" | "LEAD";

export default function WhatsAppLogsPage() {
  const [gym, setGym] = useState<Gym | null>(null);
  const [mode, setMode] = useState<"SANDBOX" | "LIVE">("SANDBOX");
  const [logs, setLogs] = useState<WhatsAppMessage[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [filter, setFilter] = useState<RoleFilter>("ALL");
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [chatInput, setChatInput] = useState("");
  const [attachQr, setAttachQr] = useState(false);
  const [sending, setSending] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [outboxRes, memRes] = await Promise.all([
      fetch("/api/gyms/iron-pulse-fitness/whatsapp", { cache: "no-store" }),
      fetch("/api/gyms/iron-pulse-fitness/members", { cache: "no-store" }),
    ]);
    if (outboxRes.ok) {
      const data = (await outboxRes.json()) as {
        gym: Gym;
        whatsappMode: "SANDBOX" | "LIVE";
        logs: WhatsAppMessage[];
      };
      setGym(data.gym);
      setMode(data.whatsappMode);
      setLogs(data.logs);
    }
    if (memRes.ok) {
      const data = (await memRes.json()) as { members: Member[] };
      setMembers(data.members);
      if (!selectedMemberId && data.members[0]) {
        setSelectedMemberId(data.members[0].id);
      }
    }
  }, [selectedMemberId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function switchMode(next: "SANDBOX" | "LIVE") {
    await fetch("/api/gyms/iron-pulse-fitness/whatsapp", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "SET_MODE", mode: next }),
    });
    setMode(next);
    setStatusMsg(`Switched WhatsApp Mode to ${next}`);
    await loadAll();
  }

  async function sendDailyHisaabNow() {
    setSending(true);
    setStatusMsg(null);
    try {
      await fetch("/api/cron/daily-summary?force=true", { method: "POST" });
      setFilter("OWNER");
      setStatusMsg(`9:00 PM Daily Hisaab sent to Owner (${gym?.ownerPhone})`);
      await loadAll();
    } finally {
      setSending(false);
    }
  }

  async function simulateLeadInquiry() {
    setSending(true);
    setStatusMsg(null);
    try {
      await fetch("/api/webhooks/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gymSlug: "iron-pulse-fitness",
          from: "919826055443",
          name: "Rohan Prospect",
          text: "Fees kya hai? Monthly & yearly plan details bhejo",
        }),
      });
      setFilter("LEAD");
      setStatusMsg("Simulated inbound lead inquiry + auto-replied with PhonePe QR!");
      await loadAll();
    } finally {
      setSending(false);
    }
  }

  async function handleSendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!chatInput.trim() || !gym) return;
    setSending(true);
    setStatusMsg(null);

    try {
      const targetRole: "OWNER" | "MEMBER" | "LEAD" =
        filter === "OWNER"
          ? "OWNER"
          : filter === "LEAD"
            ? "LEAD"
            : "MEMBER";

      const selectedMember = members.find((m) => m.id === selectedMemberId);
      const toPhone =
        targetRole === "OWNER"
          ? gym.ownerPhone
          : selectedMember?.phone ?? gym.ownerPhone;
      const recipientName =
        targetRole === "OWNER"
          ? gym.ownerName
          : selectedMember?.fullName ?? "Member";

      const res = await fetch("/api/gyms/iron-pulse-fitness/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SEND_CUSTOM",
          recipientRole: targetRole,
          toPhone,
          recipientName,
          body: chatInput.trim(),
          attachQr,
        }),
      });
      if (res.ok) {
        setChatInput("");
        setStatusMsg(
          `Message sent to ${recipientName} (${toPhone}) in ${mode} mode`
        );
        await loadAll();
      }
    } finally {
      setSending(false);
    }
  }

  const filtered = logs.filter((l) => {
    if (filter === "ALL") return true;
    return l.recipientRole === filter;
  });

  const ownerCount = logs.filter((l) => l.recipientRole === "OWNER").length;
  const memberCount = logs.filter((l) => l.recipientRole === "MEMBER").length;
  const leadCount = logs.filter((l) => l.recipientRole === "LEAD").length;

  return (
    <div className="min-h-screen pb-40">
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#06070a]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-2xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Link
              href="/"
              className="rounded-lg p-1 text-zinc-400 hover:bg-white/10"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <div>
              <h1 className="text-base font-bold">
                WhatsApp Chat &amp; Outbox Inspector
              </h1>
              <p className="text-xs text-zinc-400">
                Chat live, send 9 PM Hisaab, or attach PhonePe QR
              </p>
            </div>
          </div>

          <div className="inline-flex rounded-xl border border-white/10 bg-zinc-900 p-0.5 text-xs">
            <button
              onClick={() => switchMode("SANDBOX")}
              className={`rounded-lg px-2.5 py-1 font-semibold ${
                mode === "SANDBOX"
                  ? "bg-emerald-600 text-white"
                  : "text-zinc-400"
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
              <button
                onClick={sendDailyHisaabNow}
                disabled={sending}
                className="mt-2 inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/25"
              >
                <Sparkles className="h-3 w-3" /> Send 9 PM Hisaab Now
              </button>
            </CardContent>
          </Card>

          <Card className="border-purple-500/25">
            <CardContent className="flex items-center gap-2.5 p-3 text-xs">
              <img
                src="/assets/phonepe-qr.jpg"
                alt="PhonePe QR"
                className="h-16 w-10 shrink-0 rounded bg-black object-contain"
              />
              <div>
                <div className="font-semibold text-purple-300">
                  Member/Lead Media
                </div>
                <div className="text-[11px] text-zinc-300">
                  <code>/assets/phonepe-qr.jpg</code>
                </div>
                <button
                  onClick={simulateLeadInquiry}
                  disabled={sending}
                  className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  <Bot className="h-3 w-3" /> Test Lead Bot
                </button>
              </div>
            </CardContent>
          </Card>
        </div>

        {statusMsg && (
          <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
            {statusMsg}
          </div>
        )}

        {/* Filter Tabs */}
        <div className="flex gap-1.5 overflow-x-auto">
          {(["ALL", "OWNER", "MEMBER", "LEAD"] as RoleFilter[]).map((tab) => (
            <button
              key={tab}
              onClick={() => setFilter(tab)}
              className={`shrink-0 rounded-full border px-3 py-1 text-xs font-semibold transition ${
                filter === tab
                  ? "border-orange-500 bg-orange-500 text-white"
                  : "border-white/10 bg-zinc-900 text-zinc-400"
              }`}
            >
              {tab === "ALL"
                ? `All (${logs.length})`
                : tab === "OWNER"
                  ? `You / Personal Notes (${ownerCount})`
                  : tab === "MEMBER"
                    ? `Members (${memberCount})`
                    : `Leads (${leadCount})`}
            </button>
          ))}
        </div>

        {/* WhatsApp Chat Stream */}
        <div
          className="space-y-3 rounded-2xl border border-white/10 bg-[#0b141a] p-4"
          style={{
            backgroundImage:
              "radial-gradient(rgba(255,255,255,0.03) 1px, transparent 0)",
            backgroundSize: "18px 18px",
          }}
        >
          {filtered.length === 0 ? (
            <div className="py-8 text-center text-xs text-zinc-400">
              <p className="mb-3">
                No messages in <strong>{filter}</strong> yet.
              </p>
              {filter === "OWNER" ? (
                <Button size="sm" onClick={sendDailyHisaabNow} disabled={sending}>
                  Send 9 PM Daily Hisaab to Owner Now
                </Button>
              ) : (
                <Button size="sm" onClick={simulateLeadInquiry} disabled={sending}>
                  Simulate Incoming Lead Message
                </Button>
              )}
            </div>
          ) : (
            [...filtered].reverse().map((m) => {
              const isOutbound = m.direction === "OUTBOUND";
              return (
                <div
                  key={m.id}
                  className={`flex ${isOutbound ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[88%] space-y-2 rounded-2xl px-3.5 py-2.5 text-xs shadow ${
                      isOutbound
                        ? "rounded-tr-sm bg-[#005c4b] text-zinc-100"
                        : "rounded-tl-sm bg-[#202c33] text-zinc-100"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-1.5">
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
                      <span className="font-semibold text-white">
                        {m.recipientName ?? m.phone}
                      </span>
                      <span className="text-[10px] text-zinc-300">
                        {m.phone}
                      </span>
                    </div>

                    <div className="whitespace-pre-line leading-relaxed">
                      {m.body}
                    </div>

                    {m.mediaUrl && (
                      <div className="flex items-center gap-2.5 rounded-xl bg-black/30 p-2">
                        <img
                          src={m.mediaUrl}
                          alt="PhonePe QR Attachment"
                          className="h-20 w-12 rounded bg-black object-contain"
                        />
                        <div className="text-[11px] text-purple-200">
                          <div className="flex items-center gap-1 font-semibold">
                            <ImageIcon className="h-3 w-3" /> PhonePe QR Attached
                          </div>
                          <div className="text-zinc-300">GANESH AGARWAL</div>
                        </div>
                      </div>
                    )}

                    {m.payloadJson && (
                      <details className="rounded bg-black/25 p-1.5">
                        <summary className="cursor-pointer text-[10px] text-zinc-300">
                          View Cloud API Payload ({m.deliveryMode ?? "SANDBOX"})
                        </summary>
                        <pre className="mt-1 overflow-x-auto text-[10px] text-emerald-300">
                          {JSON.stringify(m.payloadJson, null, 2)}
                        </pre>
                      </details>
                    )}

                    <div className="flex items-center justify-end gap-1 text-[10px] text-zinc-300">
                      <span>
                        {new Date(m.createdAt).toLocaleTimeString("en-IN", {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      <Badge variant="muted" className="py-0 text-[9px]">
                        {m.deliveryStatus}
                      </Badge>
                      {isOutbound && (
                        <CheckCheck className="h-3.5 w-3.5 text-sky-300" />
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </main>

      {/* Fixed Interactive Chat Composer */}
      <div className="fixed bottom-16 left-0 right-0 z-30 border-t border-white/10 bg-[#111b21]/95 px-3 py-2.5 backdrop-blur-xl">
        <form
          onSubmit={handleSendChat}
          className="mx-auto flex max-w-2xl flex-col gap-2"
        >
          <div className="flex items-center gap-2">
            {filter !== "OWNER" && members.length > 0 && (
              <select
                className="h-8 flex-1 rounded-lg border border-white/10 bg-[#202c33] px-2 text-xs text-white"
                value={selectedMemberId}
                onChange={(e) => setSelectedMemberId(e.target.value)}
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>
                    To: {m.fullName} ({m.phone}) [{m.status}]
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={() => setAttachQr(!attachQr)}
              className={`inline-flex h-8 shrink-0 items-center gap-1 rounded-lg border px-2.5 text-[11px] font-semibold transition ${
                attachQr
                  ? "border-purple-400 bg-purple-600/30 text-purple-200"
                  : "border-white/10 bg-[#202c33] text-zinc-400"
              }`}
            >
              <Paperclip className="h-3 w-3" />
              {attachQr ? "QR Attached" : "Attach QR"}
            </button>
          </div>

          <div className="flex gap-2">
            <Input
              placeholder={
                filter === "OWNER"
                  ? `Message Owner (${gym?.ownerPhone ?? "+91..."})...`
                  : "Type a WhatsApp message to send..."
              }
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              className="bg-[#202c33]"
            />
            <Button
              type="submit"
              disabled={sending || !chatInput.trim()}
              className="shrink-0 bg-emerald-600 from-emerald-600 to-emerald-500"
            >
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </form>
      </div>

      <MobileNav slug="iron-pulse-fitness" />
    </div>
  );
}
