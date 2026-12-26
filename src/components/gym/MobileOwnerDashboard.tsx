"use client";

import { useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  Bot,
  CheckCircle2,
  Clock,
  IndianRupee,
  Lock,
  MessageCircle,
  Phone,
  QrCode,
  RotateCcw,
  Send,
  Shield,
  Sparkles,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import type {
  DashboardPayload,
  MembershipPlan,
  NeedsYouTask,
  WhatsAppMessage,
} from "@/types/domain";
import { formatINR, toPaise } from "@/lib/currency";
import { MobileNav } from "@/components/gym/MobileNav";
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
  Label,
} from "@/components/ui/primitives";

interface MobileOwnerDashboardProps {
  slug: string;
  data: DashboardPayload;
  plans?: MembershipPlan[];
  automationToast: string | null;
  onWipeDemo?: () => void;
  onSeedDemo?: () => void;
  onResetDummyDemo?: () => void;
  onRefresh: () => void;
}

function renderFormattedToast(text: string) {
  return text.split("\n").map((line, lineIdx) => {
    const parts = line.split(/(\*[^*]+\*)/g);
    return (
      <div key={lineIdx} className="min-h-[1rem]">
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

export function MobileOwnerDashboard({
  slug,
  data,
  plans = [],
  automationToast,
  onResetDummyDemo,
  onRefresh,
}: MobileOwnerDashboardProps) {
  const [viewRole, setViewRole] = useState<"GYM_OWNER" | "GYM_STAFF">("GYM_OWNER");
  const [waMode, setWaMode] = useState<"SANDBOX" | "LIVE">(data.whatsappMode);
  const [liveToast, setLiveToast] = useState<string | null>(null);
  const [outboxOpen, setOutboxOpen] = useState(false);

  // Front-Desk Payment QR & Registration Modal
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<"COLLECT" | "REGISTER">("COLLECT");
  const [collectTask, setCollectTask] = useState<NeedsYouTask | null>(null);
  const [collectAmountRupees, setCollectAmountRupees] = useState("1200");
  const [collectMethod, setCollectMethod] = useState<"UPI_MANUAL" | "CASH">("UPI_MANUAL");
  const [collectUtr, setCollectUtr] = useState("");
  const [modalError, setModalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Register New Member inside Front-Desk Modal
  const [regName, setRegName] = useState("");
  const [regPhone, setRegPhone] = useState("");
  const [regPlanId, setRegPlanId] = useState(plans[0]?.id ?? "");
  const [regPaidRupees, setRegPaidRupees] = useState("1200");
  const [regMethod, setRegMethod] = useState<"UPI_MANUAL" | "CASH">("UPI_MANUAL");
  const [regUtr, setRegUtr] = useState("");

  async function toggleWaMode(next: "SANDBOX" | "LIVE") {
    setWaMode(next);
    await fetch(`/api/gyms/${slug}/whatsapp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "SET_MODE", mode: next }),
    });
    setLiveToast(
      `WhatsApp Mode switched to *${next}* (${
        next === "SANDBOX"
          ? "Simulates & logs payloads in Outbox Drawer"
          : "Sends live via Meta Cloud API v21.0"
      })`
    );
    onRefresh();
  }

  async function handleSendQrReminder(task: NeedsYouTask) {
    setLiveToast(null);
    const res = await fetch(`/api/gyms/${slug}/whatsapp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "SEND_QR_REMINDER",
        memberId: task.memberId,
        enforceIdempotency: false,
      }),
    });
    const json = await res.json();
    if (res.ok && json.message) {
      setLiveToast(
        `Sent WhatsApp QR Reminder (+ *phonepe-qr.jpg*) to *${task.memberName}* (${task.phone}) [${json.message.deliveryMode}]`
      );
      setOutboxOpen(true);
      onRefresh();
    }
  }

  async function handleSimulateInboundLead() {
    const res = await fetch(`/api/webhooks/whatsapp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        gymSlug: slug,
        from: `919826${Math.floor(100000 + Math.random() * 899999)}`,
        name: "Rohan Prospect",
        text: "Fees kya hai? Monthly & yearly plan details bhejo",
      }),
    });
    const json = await res.json();
    if (res.ok) {
      setLiveToast(
        `Inbound Lead Auto-Responder fired! New LEAD logged in CRM + Rate Card & PhonePe QR sent to prospect.`
      );
      setOutboxOpen(true);
      onRefresh();
    }
  }

  async function handleSendMorningBriefing() {
    const res = await fetch(`/api/gyms/${slug}/whatsapp`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "TEST_MORNING_BRIEFING" }),
    });
    const json = (await res.json()) as { message?: { body?: string } };
    if (res.ok && json.message?.body) {
      setLiveToast(
        `Routed exclusively to Owner Personal Note (${data.gym.ownerPhone}):\n\n${json.message.body}`
      );
      setOutboxOpen(true);
      onRefresh();
    }
  }

  async function handleSendOwnerHisaab() {
    const res = await fetch(`/api/cron/daily-summary?force=true`, {
      method: "POST",
    });
    const json = (await res.json()) as {
      previews?: Array<{ gymSlug: string; message: string }>;
    };
    const match =
      json.previews?.find((p) => p.gymSlug === slug) ?? json.previews?.[0];
    setLiveToast(
      `Routed exclusively to Owner (${data.gym.ownerPhone}):\n\n${match?.message ?? "Daily Hisaab sent."}`
    );
    setOutboxOpen(true);
    onRefresh();
  }

  function openCollectModal(task?: NeedsYouTask) {
    setModalError(null);
    setModalTab("COLLECT");
    if (task) {
      setCollectTask(task);
      setCollectAmountRupees(String((task.amountDuePaise ?? 120_000) / 100));
    } else {
      const firstDue = data.needsYouToday.find(
        (t) => t.category === "OVERDUE_BAAKI"
      );
      setCollectTask(firstDue ?? null);
      setCollectAmountRupees(
        String(((firstDue?.amountDuePaise ?? 120_000) as number) / 100)
      );
    }
    setCollectMethod("UPI_MANUAL");
    setCollectUtr("");
    setQrModalOpen(true);
  }

  async function submitCollect(e: React.FormEvent) {
    e.preventDefault();
    if (!collectTask) {
      setModalError("Select a member with pending Baaki or switch to Register tab.");
      return;
    }
    setSubmitting(true);
    setModalError(null);
    try {
      const res = await fetch(`/api/gyms/${slug}/payments`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "MANUAL_VERIFY",
          memberId: collectTask.memberId,
          amountPaise: toPaise(collectAmountRupees),
          method: collectMethod,
          utrNumber: collectMethod === "UPI_MANUAL" ? collectUtr : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setModalError(json.error ?? "Payment verification failed");
        return;
      }
      setLiveToast(
        `Verified *${formatINR(json.payment.amountPaise)}* from *${collectTask.memberName}* (${json.payment.receiptNumber})`
      );
      setQrModalOpen(false);
      onRefresh();
    } catch {
      setModalError("Network error while recording payment");
    } finally {
      setSubmitting(false);
    }
  }

  async function submitRegister(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setModalError(null);
    try {
      const selectedPlan =
        plans.find((p) => p.id === regPlanId) ?? plans[0];
      const res = await fetch(`/api/gyms/${slug}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: regName,
          phone: regPhone,
          planId: selectedPlan?.id,
          paidNowPaise: toPaise(regPaidRupees || "0"),
          paymentMethod: regMethod,
          utrNumber: regMethod === "UPI_MANUAL" ? regUtr : undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setModalError(json.error ?? "Registration failed");
        return;
      }
      setLiveToast(
        `Registered *${json.member.fullName}* (${json.member.phone}) • Expiry: *${json.member.planEndDate}* • Due: *${formatINR(json.invoice.stillDuePaise)}*`
      );
      setQrModalOpen(false);
      setRegName("");
      setRegPhone("");
      setRegUtr("");
      onRefresh();
    } catch {
      setModalError("Network error while registering member");
    } finally {
      setSubmitting(false);
    }
  }

  const maxRush = Math.max(
    1,
    ...data.rushHour.slots.map((s) => Math.max(s.todayCount, s.baselineAvg))
  );

  const totalToday = Math.max(1, data.kpis.collectedTodayPaise);
  const cashPct = Math.round((data.kpis.todayCashPaise / totalToday) * 100);
  const upiPct = Math.round((data.kpis.todayUpiPaise / totalToday) * 100);
  const rzpPct = Math.max(0, 100 - cashPct - upiPct);

  const dueTasks = data.needsYouToday.filter(
    (t) => t.category === "OVERDUE_BAAKI"
  );

  return (
    <div className="min-h-screen pb-36">
      {/* Top Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#06070a]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-xs font-extrabold text-white shadow-lg shadow-orange-500/20">
              IP
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-tight sm:text-base">
                  {data.gym.name}
                </h1>
              </div>
              <p className="text-[11px] text-zinc-400">
                Owner: {data.gym.ownerName} • {data.gym.ownerPhone}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => setOutboxOpen(true)}
              className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300"
            >
              <Bot className="h-3.5 w-3.5" /> Outbox ({data.whatsappHistory.length})
            </button>
            <Link href={`/g/${slug}/checkin`}>
              <Button size="sm" className="gap-1 px-2.5">
                <QrCode className="h-4 w-4" />
              </Button>
            </Link>
          </div>
        </div>

        {/* Role + WhatsApp Sandbox/Live + Reset Demo Controls */}
        <div className="mx-auto flex max-w-xl flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] px-4 py-1.5 text-[11px]">
          <div className="flex items-center gap-1.5">
            <Shield className="h-3 w-3 text-orange-400" />
            <div className="inline-flex rounded-lg border border-white/10 bg-zinc-900 p-0.5">
              <button
                onClick={() => setViewRole("GYM_OWNER")}
                className={`rounded-md px-2 py-0.5 font-semibold ${
                  viewRole === "GYM_OWNER"
                    ? "bg-orange-500 text-white"
                    : "text-zinc-400"
                }`}
              >
                Owner
              </button>
              <button
                onClick={() => setViewRole("GYM_STAFF")}
                className={`rounded-md px-2 py-0.5 font-semibold ${
                  viewRole === "GYM_STAFF"
                    ? "bg-sky-600 text-white"
                    : "text-zinc-400"
                }`}
              >
                Staff
              </button>
            </div>

            <div className="inline-flex rounded-lg border border-white/10 bg-zinc-900 p-0.5">
              <button
                onClick={() => toggleWaMode("SANDBOX")}
                className={`rounded-md px-2 py-0.5 font-semibold ${
                  waMode === "SANDBOX"
                    ? "bg-emerald-600 text-white"
                    : "text-zinc-400"
                }`}
              >
                WA Sandbox
              </button>
              <button
                onClick={() => toggleWaMode("LIVE")}
                className={`rounded-md px-2 py-0.5 font-semibold ${
                  waMode === "LIVE"
                    ? "bg-red-600 text-white"
                    : "text-zinc-400"
                }`}
              >
                WA Live
              </button>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {onResetDummyDemo && (
              <button
                onClick={onResetDummyDemo}
                className="inline-flex items-center gap-1 font-medium text-amber-300 hover:text-amber-200"
              >
                <RotateCcw className="h-3 w-3" /> Reset Dummy Data
              </button>
            )}
            <Link
              href="/admin/gyms/new"
              className="font-medium text-zinc-400 hover:text-white"
            >
              Agency
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-4 px-4 py-4">
        {(liveToast || automationToast) && (
          <div className="space-y-0.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
            {renderFormattedToast(liveToast ?? automationToast ?? "")}
          </div>
        )}

        {/* Hero Collection Card */}
        <Card className="overflow-hidden border-orange-500/20 bg-gradient-to-br from-zinc-900 via-zinc-900 to-orange-950/30">
          <CardContent className="space-y-3 p-4">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-medium text-zinc-400">
                  Collected Today (IST)
                </div>
                {viewRole === "GYM_OWNER" ? (
                  <div className="mt-1 font-mono text-3xl font-extrabold tracking-tight text-emerald-400 tabular-nums">
                    {formatINR(data.kpis.collectedTodayPaise)}
                  </div>
                ) : (
                  <div className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-zinc-400">
                    <Lock className="h-4 w-4 text-sky-400" />
                    Monthly &amp; Net Totals locked to Owner
                  </div>
                )}
              </div>
              <Button
                size="sm"
                onClick={() => {
                  setModalTab("REGISTER");
                  setQrModalOpen(true);
                }}
              >
                <UserPlus className="h-3.5 w-3.5" /> + Member
              </Button>
            </div>

            {viewRole === "GYM_OWNER" && data.kpis.collectedTodayPaise > 0 && (
              <div className="space-y-1.5">
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="bg-amber-400"
                    style={{ width: `${cashPct}%` }}
                  />
                  <div
                    className="bg-emerald-400"
                    style={{ width: `${upiPct}%` }}
                  />
                  <div
                    className="bg-sky-400"
                    style={{ width: `${rzpPct}%` }}
                  />
                </div>
                <div className="flex flex-wrap justify-between gap-2 text-[11px] text-zinc-300 tabular-nums">
                  <span>Cash {formatINR(data.kpis.todayCashPaise)}</span>
                  <span>PhonePe/UPI {formatINR(data.kpis.todayUpiPaise)}</span>
                  <span>Razorpay {formatINR(data.kpis.todayRazorpayPaise)}</span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Secondary KPI Cards */}
        <section className="grid grid-cols-3 gap-2.5">
          <Card>
            <CardContent className="p-3">
              <div className="text-[11px] text-zinc-400">This Month</div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums">
                {viewRole === "GYM_OWNER"
                  ? formatINR(data.kpis.collectedThisMonthPaise)
                  : "••••••"}
              </div>
            </CardContent>
          </Card>

          <Card className="border-amber-500/20">
            <CardContent className="p-3">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Still Due</span>
                <AlertTriangle className="h-3 w-3 text-amber-400" />
              </div>
              <div className="mt-1 font-mono text-base font-bold text-amber-400 tabular-nums">
                {formatINR(data.kpis.stillDuePaise)}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="p-3">
              <div className="flex items-center justify-between text-[11px] text-zinc-400">
                <span>Active</span>
                <Users className="h-3 w-3 text-sky-400" />
              </div>
              <div className="mt-1 font-mono text-base font-bold tabular-nums">
                {data.kpis.activeMembersCount}{" "}
                <span className="text-[10px] font-normal text-zinc-400">
                  ({data.kpis.todayCheckInsCount} in)
                </span>
              </div>
            </CardContent>
          </Card>
        </section>

        {/* Rush Hour Analytics */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Activity className="h-4 w-4 text-orange-400" />
                Live Rush Hour Analytics
              </CardTitle>
              <Badge variant="default">
                {data.kpis.todayCheckInsCount} today
              </Badge>
            </div>
            <p className="flex items-center gap-1.5 pt-1 text-xs font-medium text-amber-300">
              <Clock className="h-3.5 w-3.5" />
              {data.rushHour.nextRushCallout}
            </p>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="flex items-end justify-between gap-1 pt-1">
              {data.rushHour.slots.map((slot) => {
                const todayH = Math.round((slot.todayCount / maxRush) * 68);
                const baseH = Math.round((slot.baselineAvg / maxRush) * 68);
                return (
                  <div
                    key={slot.hour}
                    className="flex flex-1 flex-col items-center gap-1"
                  >
                    <div className="flex h-16 w-full items-end justify-center gap-0.5">
                      <div
                        className="w-2 rounded-t bg-gradient-to-t from-orange-600 to-amber-400"
                        style={{ height: `${Math.max(todayH, 3)}px` }}
                      />
                      <div
                        className="w-2 rounded-t bg-zinc-700/80"
                        style={{ height: `${Math.max(baseH, 3)}px` }}
                      />
                    </div>
                    <span className="text-[9px] text-zinc-500">{slot.hour}</span>
                  </div>
                );
              })}
            </div>
          </CardContent>
        </Card>

        {/* How This Works — Zero-Work Automation Explainer Card */}
        <Card className="border-white/10 bg-zinc-900/60">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5">
                <Sparkles className="h-4 w-4 text-orange-400" />
                How This Works (Zero Manual Work)
              </span>
              <Badge variant="success">AUTO PILOT</Badge>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/60 p-2.5">
                <div className="font-semibold text-white">1. Payment → Auto Receipt</div>
                <div className="text-[11px] text-zinc-400">
                  UPI UTR/Razorpay updates portal &amp; sends WhatsApp receipt.
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/60 p-2.5">
                <div className="font-semibold text-white">2. 3-Day Ultimatum</div>
                <div className="text-[11px] text-zinc-400">
                  Auto WhatsApp QR reminder 3 days before expiry/Baaki.
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/60 p-2.5">
                <div className="font-semibold text-white">3. Lead + Human Handoff</div>
                <div className="text-[11px] text-zinc-400">
                  XYZ gets rate card; Owner gets Personal Note alert &amp; 24h pause.
                </div>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-zinc-950/60 p-2.5">
                <div className="font-semibold text-white">4. 9 AM &amp; 9 PM Note</div>
                <div className="text-[11px] text-zinc-400">
                  Owner-only Personal Note — never in customer chats.
                </div>
              </div>
            </div>

            {viewRole === "GYM_OWNER" && (
              <div className="grid grid-cols-2 gap-2 pt-1">
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleSendMorningBriefing}
                >
                  <Clock className="h-3.5 w-3.5 text-sky-400" /> Test Send 9 AM Report
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={handleSendOwnerHisaab}
                >
                  <Send className="h-3.5 w-3.5 text-amber-400" /> Test Send 9 PM Hisaab
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Needs You Today Action List with 1-Tap Send QR Reminder on WhatsApp */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Needs You Today ({data.needsYouToday.length})
            </h2>
            <Link
              href="/whatsapp-logs"
              className="text-xs font-medium text-emerald-400 hover:underline"
            >
              WhatsApp Inspector →
            </Link>
          </div>

          {data.needsYouToday.map((task) => (
            <Card key={task.id} className="transition hover:border-white/20">
              <CardContent className="space-y-2.5 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold">
                        {task.memberName}
                      </span>
                      <Badge
                        variant={
                          task.category === "OVERDUE_BAAKI"
                            ? "danger"
                            : task.category === "EXPIRING"
                              ? "warning"
                              : "default"
                        }
                      >
                        {task.headline}
                      </Badge>
                    </div>
                    <p className="text-xs text-zinc-400">
                      {task.phone} • {task.subtext}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {task.category === "OVERDUE_BAAKI" && (
                      <Button
                        size="sm"
                        onClick={() => openCollectModal(task)}
                        className="h-8 px-2.5 text-xs"
                      >
                        <IndianRupee className="h-3.5 w-3.5" /> Mark Paid
                      </Button>
                    )}
                    <a href={`tel:${task.phone}`}>
                      <Button size="sm" variant="outline" className="h-8 w-8 p-0">
                        <Phone className="h-3.5 w-3.5 text-sky-400" />
                      </Button>
                    </a>
                  </div>
                </div>

                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => handleSendQrReminder(task)}
                  className="w-full justify-center border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                >
                  <MessageCircle className="h-3.5 w-3.5" />
                  Send QR Reminder on WhatsApp (phonepe-qr.jpg)
                </Button>
              </CardContent>
            </Card>
          ))}
        </section>
      </main>

      {/* Floating Live Demo Control Bar (3 Required Pitch Buttons) */}
      <div className="fixed bottom-16 left-0 right-0 z-30 px-3">
        <div className="mx-auto flex max-w-xl items-center gap-1.5 rounded-2xl border border-orange-500/30 bg-zinc-950/95 p-1.5 shadow-2xl backdrop-blur-xl">
          <Button
            size="sm"
            variant="secondary"
            onClick={handleSimulateInboundLead}
            className="flex-1 px-2 text-[11px]"
          >
            <Bot className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
            <span className="truncate">Lead &ldquo;Fees?&rdquo;</span>
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={handleSendOwnerHisaab}
            className="flex-1 px-2 text-[11px]"
          >
            <Send className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            <span className="truncate">9 PM Hisaab</span>
          </Button>
          <Button
            size="sm"
            onClick={() => openCollectModal()}
            className="flex-1 px-2 text-[11px]"
          >
            <QrCode className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">PhonePe QR</span>
          </Button>
        </div>
      </div>

      {/* Front-Desk Registration & PhonePe QR Payment Modal */}
      {qrModalOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 p-3 backdrop-blur-sm sm:items-center">
          <Card className="max-h-[90vh] w-full max-w-md overflow-y-auto border-orange-500/30 bg-zinc-950">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div className="flex gap-1.5 rounded-xl bg-zinc-900 p-1">
                <button
                  onClick={() => setModalTab("COLLECT")}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                    modalTab === "COLLECT"
                      ? "bg-orange-500 text-white"
                      : "text-zinc-400"
                  }`}
                >
                  Collect Fee / QR
                </button>
                <button
                  onClick={() => setModalTab("REGISTER")}
                  className={`rounded-lg px-3 py-1 text-xs font-semibold ${
                    modalTab === "REGISTER"
                      ? "bg-orange-500 text-white"
                      : "text-zinc-400"
                  }`}
                >
                  Register Member
                </button>
              </div>
              <button
                onClick={() => setQrModalOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>

            <CardContent className="space-y-3">
              {/* Embedded PhonePe Merchant QR (GANESH AGARWAL) */}
              <div className="flex items-center gap-3 rounded-2xl border border-purple-500/30 bg-purple-950/20 p-3">
                <img
                  src="/assets/phonepe-qr.jpg"
                  alt="PhonePe Merchant QR GANESH AGARWAL"
                  className="h-44 w-28 shrink-0 rounded-xl bg-black object-contain p-0.5 shadow"
                />
                <div className="space-y-1 text-xs">
                  <div className="font-bold text-white">
                    PhonePe Merchant QR
                  </div>
                  <div className="font-semibold text-purple-300">
                    GANESH AGARWAL
                  </div>
                  <div className="font-mono text-base font-extrabold text-emerald-400">
                    Collect:{" "}
                    {modalTab === "COLLECT"
                      ? `₹${collectAmountRupees || 0}`
                      : `₹${regPaidRupees || 0}`}
                  </div>
                  <div className="text-[11px] text-zinc-400">
                    Enter 12-digit PhonePe UTR below after verifying in app.
                  </div>
                </div>
              </div>

              {modalError && (
                <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-300">
                  {modalError}
                </div>
              )}

              {modalTab === "COLLECT" ? (
                <form onSubmit={submitCollect} className="space-y-3">
                  <div>
                    <Label>Member with Pending Baaki</Label>
                    <select
                      className="flex h-10 w-full rounded-xl border border-white/10 bg-zinc-900 px-3 text-xs"
                      value={collectTask?.memberId ?? ""}
                      onChange={(e) => {
                        const found = dueTasks.find(
                          (t) => t.memberId === e.target.value
                        );
                        setCollectTask(found ?? null);
                        if (found) {
                          setCollectAmountRupees(
                            String((found.amountDuePaise ?? 0) / 100)
                          );
                        }
                      }}
                    >
                      {dueTasks.map((t) => (
                        <option key={t.memberId} value={t.memberId}>
                          {t.memberName} — {t.headline}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label>Amount (₹)</Label>
                      <Input
                        type="number"
                        min="1"
                        required
                        value={collectAmountRupees}
                        onChange={(e) => setCollectAmountRupees(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>Mode</Label>
                      <select
                        className="flex h-10 w-full rounded-xl border border-white/10 bg-zinc-900 px-2 text-xs"
                        value={collectMethod}
                        onChange={(e) =>
                          setCollectMethod(
                            e.target.value as "UPI_MANUAL" | "CASH"
                          )
                        }
                      >
                        <option value="UPI_MANUAL">PhonePe UPI (UTR)</option>
                        <option value="CASH">Cash</option>
                      </select>
                    </div>
                  </div>

                  {collectMethod === "UPI_MANUAL" && (
                    <div>
                      <Label>12-Digit PhonePe UTR *</Label>
                      <Input
                        required
                        maxLength={12}
                        placeholder="e.g. 412345678908 (or test duplicate)"
                        value={collectUtr}
                        onChange={(e) => setCollectUtr(e.target.value)}
                      />
                    </div>
                  )}

                  <Button type="submit" className="w-full" disabled={submitting}>
                    <CheckCircle2 className="h-4 w-4" />
                    {submitting ? "Verifying..." : "Mark Paid & Clear Baaki"}
                  </Button>
                </form>
              ) : (
                <form onSubmit={submitRegister} className="space-y-2.5">
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label>Full Name *</Label>
                      <Input
                        required
                        placeholder="Nikhil Joshi"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                      />
                    </div>
                    <div>
                      <Label>Phone (10-digit OK) *</Label>
                      <Input
                        required
                        placeholder="9826012345"
                        value={regPhone}
                        onChange={(e) => setRegPhone(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label>Plan</Label>
                      <select
                        className="flex h-10 w-full rounded-xl border border-white/10 bg-zinc-900 px-2 text-xs"
                        value={regPlanId}
                        onChange={(e) => {
                          setRegPlanId(e.target.value);
                          const p = plans.find((x) => x.id === e.target.value);
                          if (p) setRegPaidRupees(String(p.feePaise / 100));
                        }}
                      >
                        {plans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({formatINR(p.feePaise)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <Label>Paid Now (₹)</Label>
                      <Input
                        type="number"
                        min="0"
                        value={regPaidRupees}
                        onChange={(e) => setRegPaidRupees(e.target.value)}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <Label>Mode</Label>
                      <select
                        className="flex h-10 w-full rounded-xl border border-white/10 bg-zinc-900 px-2 text-xs"
                        value={regMethod}
                        onChange={(e) =>
                          setRegMethod(e.target.value as "UPI_MANUAL" | "CASH")
                        }
                      >
                        <option value="UPI_MANUAL">PhonePe UPI (UTR)</option>
                        <option value="CASH">Cash</option>
                      </select>
                    </div>
                    {regMethod === "UPI_MANUAL" && (
                      <div>
                        <Label>12-Digit UTR *</Label>
                        <Input
                          required
                          maxLength={12}
                          placeholder="412345678955"
                          value={regUtr}
                          onChange={(e) => setRegUtr(e.target.value)}
                        />
                      </div>
                    )}
                  </div>

                  <Button type="submit" className="w-full" disabled={submitting}>
                    {submitting ? "Registering..." : "Enroll Member & Verify"}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* WhatsApp Outbox Simulator Drawer */}
      {outboxOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-3 backdrop-blur-sm sm:items-center">
          <Card className="max-h-[85vh] w-full max-w-lg overflow-y-auto border-emerald-500/30 bg-[#0b141a]">
            <CardHeader className="flex flex-row items-center justify-between border-b border-white/10 pb-3">
              <div>
                <CardTitle className="flex items-center gap-2 text-sm text-white">
                  <Bot className="h-4 w-4 text-emerald-400" />
                  WhatsApp Outbox Simulator ({waMode})
                </CardTitle>
                <p className="text-[11px] text-zinc-400">
                  Owner Hisaab → {data.gym.ownerPhone} • Dues/Leads → Member/Lead Phone + QR
                </p>
              </div>
              <button
                onClick={() => setOutboxOpen(false)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="space-y-3 p-4">
              {[...data.whatsappHistory]
                .reverse()
                .slice(0, 8)
                .map((msg: WhatsAppMessage) => (
                  <div
                    key={msg.id}
                    className="space-y-2 rounded-xl border border-white/10 bg-[#202c33] p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <div className="flex items-center gap-1.5">
                        <Badge
                          variant={
                            msg.recipientRole === "OWNER"
                              ? "warning"
                              : msg.recipientRole === "LEAD"
                                ? "default"
                                : "success"
                          }
                        >
                          {msg.recipientRole ?? msg.direction}
                        </Badge>
                        <span className="font-semibold text-white">
                          {msg.recipientName ?? msg.phone}
                        </span>
                        <span className="text-zinc-400">({msg.phone})</span>
                      </div>
                      <Badge variant="muted">{msg.deliveryStatus}</Badge>
                    </div>

                    <div className="whitespace-pre-line text-zinc-200">
                      {msg.body}
                    </div>

                    {msg.mediaUrl && (
                      <div className="flex items-center gap-2 rounded-lg bg-black/30 p-2">
                        <img
                          src={msg.mediaUrl}
                          alt="Attached PhonePe QR"
                          className="h-20 w-12 rounded bg-black object-contain"
                        />
                        <span className="text-[11px] text-purple-300">
                          Media Attached: {msg.mediaUrl} (GANESH AGARWAL)
                        </span>
                      </div>
                    )}
                  </div>
                ))}

              <Link href="/whatsapp-logs" className="block">
                <Button variant="secondary" className="w-full">
                  Open Full Webhook &amp; Outbox Inspector (/whatsapp-logs)
                </Button>
              </Link>
            </CardContent>
          </Card>
        </div>
      )}

      <MobileNav slug={slug} />
    </div>
  );
}
