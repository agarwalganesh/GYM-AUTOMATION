"use client";

import { useState } from "react";
import {
  BadgeCheck,
  Bot,
  CheckCheck,
  IndianRupee,
  Send,
  Sparkles,
  Timer,
} from "lucide-react";
import type { Gym, WhatsAppMessage } from "@/types/domain";
import { Badge, Button, Input } from "@/components/ui/primitives";

interface WhatsAppSimulatorProps {
  gym: Gym;
  initialMessages: WhatsAppMessage[];
  onMessageTriggered?: () => void;
}

type SimTab = "LEAD_BOT" | "REMINDER" | "HISAAB";

function formatWaText(text: string) {
  return text.split("\n").map((line, i) => {
    const parts = line.split(/(\*[^*]+\*)/g);
    return (
      <div key={i} className="min-h-[1rem] break-words">
        {parts.map((part, idx) =>
          part.startsWith("*") && part.endsWith("*") && part.length > 2 ? (
            <strong key={idx} className="font-semibold text-white">
              {part.slice(1, -1)}
            </strong>
          ) : (
            <span key={idx}>{part}</span>
          )
        )}
      </div>
    );
  });
}

export function WhatsAppSimulator({
  gym,
  initialMessages,
  onMessageTriggered,
}: WhatsAppSimulatorProps) {
  const [tab, setTab] = useState<SimTab>("LEAD_BOT");
  const [messages, setMessages] = useState<WhatsAppMessage[]>(initialMessages);
  const [prospectInput, setProspectInput] = useState("");
  const [sending, setSending] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);

  async function sendLeadInquiry(text: string) {
    if (!text.trim() || sending) return;
    setSending(true);
    setStatusNote(null);

    const nowIso = new Date().toISOString();
    const optimisticInbound: WhatsAppMessage = {
      id: `tmp-in-${Date.now()}`,
      gymId: gym.id,
      phone: "+919900112233",
      direction: "INBOUND",
      messageType: "TEXT",
      body: text.trim(),
      deliveryStatus: "DELIVERED",
      createdAt: nowIso,
    };
    setMessages((prev) => [...prev, optimisticInbound]);
    setProspectInput("");

    try {
      const res = await fetch("/api/webhooks/whatsapp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          gymSlug: gym.slug,
          from: "+919900112233",
          name: "Aarav Prospect",
          text: text.trim(),
        }),
      });
      const json = (await res.json()) as {
        leadCreated?: boolean;
        autoReplied?: boolean;
        replyText?: string;
      };

      if (json.autoReplied && json.replyText) {
        const replyMsg: WhatsAppMessage = {
          id: `tmp-out-${Date.now()}`,
          gymId: gym.id,
          phone: "+919900112233",
          direction: "OUTBOUND",
          messageType: "TEXT",
          body: json.replyText,
          deliveryStatus: "READ",
          reminderStage: "LEAD_AUTOREPLY",
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, replyMsg]);
      }
      setStatusNote(
        json.leadCreated
          ? "New LEAD auto-created in CRM + Rate Card replied in <1s!"
          : "Replied within 24h WhatsApp service window!"
      );
      onMessageTriggered?.();
    } finally {
      setSending(false);
    }
  }

  async function triggerReminders() {
    setSending(true);
    setStatusNote(null);
    try {
      const res = await fetch("/api/cron/reminders", { method: "POST" });
      const json = (await res.json()) as {
        sentCount: number;
        skippedFrozenCount: number;
        fallbackManualCount: number;
      };
      const demoReminder: WhatsAppMessage = {
        id: `rem-${Date.now()}`,
        gymId: gym.id,
        phone: "+919826011003",
        direction: "OUTBOUND",
        messageType: "TEMPLATE",
        templateName: "membership_renewal_reminder",
        body: `Namaste *Rohit Patel*! Your *${gym.name}* Monthly plan expires TODAY.\n\n⚡ Renew in 10 seconds (UPI/Card):\nhttps://rzp.io/i/renew_${gym.slug}`,
        deliveryStatus: "DELIVERED",
        reminderStage: "T_0",
        createdAt: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, demoReminder]);
      setStatusNote(
        `Cron executed: ${json.sentCount} reminders sent, ${json.skippedFrozenCount} frozen skipped, ${json.fallbackManualCount} manual fallback.`
      );
      onMessageTriggered?.();
    } finally {
      setSending(false);
    }
  }

  async function triggerDailyHisaab() {
    setSending(true);
    setStatusNote(null);
    try {
      const res = await fetch("/api/cron/daily-summary?force=true", {
        method: "POST",
      });
      const json = (await res.json()) as {
        previews?: Array<{ gymSlug: string; message: string }>;
      };
      const match =
        json.previews?.find((p) => p.gymSlug === gym.slug) ?? json.previews?.[0];
      if (match) {
        const hisaabMsg: WhatsAppMessage = {
          id: `his-${Date.now()}`,
          gymId: gym.id,
          phone: gym.ownerPhone,
          direction: "OUTBOUND",
          messageType: "TEMPLATE",
          body: match.message,
          deliveryStatus: "READ",
          reminderStage: "DAILY_HISAAB",
          createdAt: new Date().toISOString(),
        };
        setMessages((prev) => [...prev, hisaabMsg]);
        setStatusNote(`Live 9:00 PM IST Daily Hisaab dispatched to ${gym.ownerPhone}`);
      }
      onMessageTriggered?.();
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Mode Switcher Tabs */}
      <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-white/10 bg-zinc-900/90 p-1">
        <button
          onClick={() => setTab("LEAD_BOT")}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
            tab === "LEAD_BOT"
              ? "bg-emerald-600 text-white shadow"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          <Bot className="h-3.5 w-3.5" /> 24/7 Lead Bot
        </button>
        <button
          onClick={() => setTab("REMINDER")}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
            tab === "REMINDER"
              ? "bg-amber-600 text-white shadow"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          <Timer className="h-3.5 w-3.5" /> Expiry Bot
        </button>
        <button
          onClick={() => setTab("HISAAB")}
          className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition ${
            tab === "HISAAB"
              ? "bg-orange-600 text-white shadow"
              : "text-zinc-400 hover:text-white"
          }`}
        >
          <IndianRupee className="h-3.5 w-3.5" /> 9 PM Hisaab
        </button>
      </div>

      {statusNote && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-300">
          <Sparkles className="h-3.5 w-3.5 shrink-0" />
          <span>{statusNote}</span>
        </div>
      )}

      {/* Realistic Dark-Mode WhatsApp Phone Frame */}
      <div className="mx-auto overflow-hidden rounded-[2rem] border-2 border-white/15 bg-[#0b141a] shadow-2xl">
        {/* WhatsApp Top Bar */}
        <div className="flex items-center justify-between bg-[#202c33] px-4 py-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-full text-xs font-bold text-white"
              style={{ backgroundColor: gym.brandColor ?? "#f97316" }}
            >
              {gym.name
                .split(" ")
                .slice(0, 2)
                .map((w) => w[0])
                .join("")
                .toUpperCase()}
            </div>
            <div>
              <div className="flex items-center gap-1 text-sm font-semibold text-white">
                <span>{gym.name}</span>
                <BadgeCheck className="h-4 w-4 text-emerald-400" />
              </div>
              <div className="text-[11px] text-emerald-400">
                Official Business Bot • online
              </div>
            </div>
          </div>
          <Badge variant="success">Meta Cloud API</Badge>
        </div>

        {/* Chat Wallpaper Stream */}
        <div
          className="flex max-h-[380px] min-h-[290px] flex-col gap-2.5 overflow-y-auto p-3.5"
          style={{
            backgroundImage:
              "radial-gradient(rgba(255,255,255,0.03) 1px, transparent 0)",
            backgroundSize: "18px 18px",
          }}
        >
          <div className="mx-auto rounded-lg bg-[#182229] px-3 py-1 text-[10px] text-zinc-400">
            🔒 End-to-end automated CRM sync • {gym.timezone}
          </div>

          {messages.map((msg) => {
            const isOutbound = msg.direction === "OUTBOUND";
            return (
              <div
                key={msg.id}
                className={`flex ${isOutbound ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed shadow ${
                    isOutbound
                      ? "rounded-tr-sm bg-[#005c4b] text-zinc-100"
                      : "rounded-tl-sm bg-[#202c33] text-zinc-100"
                  }`}
                >
                  {msg.reminderStage && (
                    <div className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                      {msg.reminderStage.replace("_", " ")}
                    </div>
                  )}
                  {formatWaText(msg.body)}
                  <div className="mt-1 flex items-center justify-end gap-1 text-[10px] text-zinc-400">
                    <span>
                      {new Date(msg.createdAt).toLocaleTimeString("en-IN", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                    {isOutbound && (
                      <CheckCheck className="h-3.5 w-3.5 text-sky-400" />
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Interactive Controls by Tab */}
        <div className="border-t border-white/10 bg-[#111b21] p-3">
          {tab === "LEAD_BOT" && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap gap-1.5">
                {[
                  "Bhaiya monthly fees kya hai?",
                  "Evening timing & address?",
                  "Free trial plan milega?",
                ].map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => sendLeadInquiry(prompt)}
                    className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-300 transition hover:bg-emerald-500/20"
                  >
                    &ldquo;{prompt}&rdquo;
                  </button>
                ))}
              </div>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  sendLeadInquiry(prospectInput);
                }}
                className="flex gap-2"
              >
                <Input
                  placeholder="Type as a new gym prospect (e.g. fees, plans)..."
                  value={prospectInput}
                  onChange={(e) => setProspectInput(e.target.value)}
                  className="bg-[#202c33]"
                />
                <Button
                  type="submit"
                  disabled={sending}
                  className="shrink-0 bg-emerald-600 from-emerald-600 to-emerald-500"
                >
                  <Send className="h-4 w-4" />
                </Button>
              </form>
            </div>
          )}

          {tab === "REMINDER" && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-zinc-400">
                Simulate 9:00 AM IST batched T-15/7/3/0 reminders (frozen
                members skipped).
              </p>
              <Button
                size="sm"
                onClick={triggerReminders}
                disabled={sending}
                className="shrink-0"
              >
                <Timer className="h-3.5 w-3.5" /> Fire Reminders
              </Button>
            </div>
          )}

          {tab === "HISAAB" && (
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs text-zinc-400">
                Simulate 9:00 PM IST Owner Daily Hisaab WhatsApp report.
              </p>
              <Button
                size="sm"
                onClick={triggerDailyHisaab}
                disabled={sending}
                className="shrink-0"
              >
                <IndianRupee className="h-3.5 w-3.5" /> Send 9 PM Hisaab
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
