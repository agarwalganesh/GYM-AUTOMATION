"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import {
  Activity,
  AlertTriangle,
  Bot,
  Clock,
  IndianRupee,
  Lock,
  MessageCircle,
  Phone,
  QrCode,
  RotateCcw,
  Shield,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import type { DashboardPayload, NeedsYouTask } from "@/types/domain";
import { formatINR, toPaise } from "@/lib/currency";
import { buildUpiDeepLink } from "@/lib/upi";
import { buildManualWhatsAppLink } from "@/lib/whatsapp";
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
  automationToast: string | null;
  onWipeDemo: () => void;
  onSeedDemo: () => void;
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
  automationToast,
  onWipeDemo,
  onSeedDemo,
  onRefresh,
}: MobileOwnerDashboardProps) {
  const [viewRole, setViewRole] = useState<"GYM_OWNER" | "GYM_STAFF">("GYM_OWNER");
  const [collectTask, setCollectTask] = useState<NeedsYouTask | null>(null);
  const [collectAmountRupees, setCollectAmountRupees] = useState("");
  const [collectMethod, setCollectMethod] = useState<"UPI_MANUAL" | "CASH">("UPI_MANUAL");
  const [collectUtr, setCollectUtr] = useState("");
  const [upiQr, setUpiQr] = useState<string | null>(null);
  const [collectError, setCollectError] = useState<string | null>(null);
  const [collectSuccess, setCollectSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!collectTask || !data.gym.upiId) {
      setUpiQr(null);
      return;
    }
    const amt = Number(collectAmountRupees) > 0 ? toPaise(collectAmountRupees) : 100_000;
    const uri = buildUpiDeepLink({
      upiId: data.gym.upiId,
      payeeName: data.gym.upiPayeeName ?? data.gym.name,
      amountPaise: amt,
      transactionNote: `${collectTask.memberName} Baaki`,
    });
    QRCode.toDataURL(uri, { width: 160, margin: 1 })
      .then(setUpiQr)
      .catch(() => {});
  }, [collectTask, collectAmountRupees, data.gym]);

  function openQuickCollect(task: NeedsYouTask) {
    setCollectTask(task);
    setCollectAmountRupees(String((task.amountDuePaise ?? 0) / 100));
    setCollectMethod("UPI_MANUAL");
    setCollectUtr("");
    setCollectError(null);
  }

  async function submitQuickCollect(e: React.FormEvent) {
    e.preventDefault();
    if (!collectTask) return;
    setSubmitting(true);
    setCollectError(null);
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
        setCollectError(json.error ?? "Verification failed");
        return;
      }
      setCollectSuccess(
        `Collected ${formatINR(json.payment.amountPaise)} from ${collectTask.memberName} (${json.payment.receiptNumber})`
      );
      setCollectTask(null);
      onRefresh();
    } catch {
      setCollectError("Network error while collecting");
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

  const monogram = data.gym.name
    .split(" ")
    .slice(0, 2)
    .map((w) => w[0])
    .join("")
    .toUpperCase();

  return (
    <div className="min-h-screen pb-24">
      {/* Premium Sticky Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#06070a]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <div className="flex items-center gap-3">
            <div
              className="flex h-10 w-10 items-center justify-center rounded-xl text-xs font-extrabold text-white shadow-lg"
              style={{
                background: `linear-gradient(135deg, ${data.gym.brandColor ?? "#f97316"}, #f59e0b)`,
              }}
            >
              {monogram}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-sm font-bold tracking-tight sm:text-base">
                  {data.gym.name}
                </h1>
                {data.gym.isDemoMode ? (
                  <Badge variant="warning">PITCH DEMO</Badge>
                ) : (
                  <Badge variant="success">LIVE</Badge>
                )}
              </div>
              <p className="text-[11px] text-zinc-400">
                {data.gym.tagline ?? `${data.gym.city} • /g/${data.gym.slug}`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <Link href={`/g/${slug}/checkin`}>
              <Button size="sm" className="gap-1.5 px-3">
                <QrCode className="h-4 w-4" /> Scan
              </Button>
            </Link>
          </div>
        </div>

        {/* Owner vs Staff Live Role Demo Bar */}
        <div className="mx-auto flex max-w-xl items-center justify-between border-t border-white/[0.06] px-4 py-1.5 text-[11px]">
          <div className="flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-orange-400" />
            <span className="text-zinc-400">Role View:</span>
            <div className="inline-flex rounded-lg border border-white/10 bg-zinc-900 p-0.5">
              <button
                onClick={() => setViewRole("GYM_OWNER")}
                className={`rounded-md px-2 py-0.5 font-semibold transition ${
                  viewRole === "GYM_OWNER"
                    ? "bg-orange-500 text-white"
                    : "text-zinc-400"
                }`}
              >
                Owner
              </button>
              <button
                onClick={() => setViewRole("GYM_STAFF")}
                className={`rounded-md px-2 py-0.5 font-semibold transition ${
                  viewRole === "GYM_STAFF"
                    ? "bg-sky-600 text-white"
                    : "text-zinc-400"
                }`}
              >
                Staff
              </button>
            </div>
          </div>

          {data.gym.isDemoMode ? (
            <button
              onClick={onWipeDemo}
              className="inline-flex items-center gap-1 text-zinc-400 hover:text-white"
            >
              <RotateCcw className="h-3 w-3" /> Wipe Demo
            </button>
          ) : (
            <button
              onClick={onSeedDemo}
              className="inline-flex items-center gap-1 text-amber-400 hover:text-amber-300"
            >
              <Sparkles className="h-3 w-3" /> Load Demo
            </button>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-4 px-4 py-4">
        {(automationToast || collectSuccess) && (
          <div className="space-y-0.5 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-200">
            {renderFormattedToast(collectSuccess ?? automationToast ?? "")}
          </div>
        )}

        {/* Hero Collection Card (Owner View) / Masked Notice (Staff View) */}
        <Card className="overflow-hidden border-orange-500/20 bg-gradient-to-br from-zinc-900 via-zinc-900 to-orange-950/30">
          <CardContent className="space-y-3 p-4">
            <div className="flex items-start justify-between">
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
              <Link href={`/g/${slug}/whatsapp`}>
                <Button size="sm" variant="secondary" className="gap-1.5">
                  <Bot className="h-3.5 w-3.5 text-emerald-400" />
                  WA Simulator
                </Button>
              </Link>
            </div>

            {viewRole === "GYM_OWNER" && data.kpis.collectedTodayPaise > 0 && (
              <div className="space-y-1.5">
                <div className="flex h-2 w-full overflow-hidden rounded-full bg-zinc-800">
                  <div
                    className="bg-amber-400"
                    style={{ width: `${cashPct}%` }}
                    title="Cash"
                  />
                  <div
                    className="bg-emerald-400"
                    style={{ width: `${upiPct}%` }}
                    title="UPI UTR"
                  />
                  <div
                    className="bg-sky-400"
                    style={{ width: `${rzpPct}%` }}
                    title="Razorpay"
                  />
                </div>
                <div className="flex flex-wrap justify-between gap-2 text-[11px] text-zinc-300 tabular-nums">
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-amber-400" /> Cash{" "}
                    {formatINR(data.kpis.todayCashPaise)}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-emerald-400" /> UPI{" "}
                    {formatINR(data.kpis.todayUpiPaise)}
                  </span>
                  <span className="flex items-center gap-1">
                    <span className="h-2 w-2 rounded-full bg-sky-400" /> RZP{" "}
                    {formatINR(data.kpis.todayRazorpayPaise)}
                  </span>
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Secondary KPIs */}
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
                <span>Baaki Due</span>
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

        {/* Live Rush Hour Analytics */}
        <Card>
          <CardHeader className="pb-2">
            <div className="flex items-center justify-between">
              <CardTitle className="flex items-center gap-2 text-sm">
                <Activity className="h-4 w-4 text-orange-400" />
                Live Rush Hour Analytics
              </CardTitle>
              <Badge variant="default">
                {data.kpis.todayCheckInsCount} check-ins
              </Badge>
            </div>
            <p className="flex items-center gap-1.5 pt-1 text-xs font-medium text-amber-300">
              <Clock className="h-3.5 w-3.5" />
              {data.rushHour.nextRushCallout}
            </p>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex items-end justify-between gap-1 pt-2">
              {data.rushHour.slots.map((slot) => {
                const todayH = Math.round((slot.todayCount / maxRush) * 76);
                const baseH = Math.round((slot.baselineAvg / maxRush) * 76);
                return (
                  <div
                    key={slot.hour}
                    className="flex flex-1 flex-col items-center gap-1"
                    title={`${slot.label} (${slot.bucket}): Today ${slot.todayCount}, Usually ${slot.baselineAvg}`}
                  >
                    <div className="flex h-20 w-full items-end justify-center gap-0.5">
                      <div
                        className="w-2 rounded-t bg-gradient-to-t from-orange-600 to-amber-400 transition-all"
                        style={{ height: `${Math.max(todayH, 3)}px` }}
                      />
                      <div
                        className="w-2 rounded-t bg-zinc-700/80 transition-all"
                        style={{ height: `${Math.max(baseH, 3)}px` }}
                      />
                    </div>
                    <span className="text-[9px] text-zinc-500">{slot.hour}</span>
                  </div>
                );
              })}
            </div>
            <div className="flex items-center justify-between border-t border-white/[0.08] pt-2 text-[11px] text-zinc-400">
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-orange-500" />{" "}
                Today
              </span>
              <span>Morning • Afternoon • Evening (IST)</span>
              <span className="flex items-center gap-1.5">
                <span className="inline-block h-2.5 w-2.5 rounded-sm bg-zinc-700" />{" "}
                Usually
              </span>
            </div>
          </CardContent>
        </Card>

        {/* Actionable Needs You Today Queue with 1-Tap Collect Modal */}
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">
              Needs You Today ({data.needsYouToday.length})
            </h2>
            <Link
              href={`/g/${slug}/members`}
              className="text-xs font-medium text-orange-400 hover:underline"
            >
              Manage All →
            </Link>
          </div>

          {data.needsYouToday.length === 0 ? (
            <Card>
              <CardContent className="p-5 text-center text-xs text-zinc-400">
                Zero pending dues, expiries, or leads! Tap &ldquo;Load Demo&rdquo;
                above anytime to preview sample gym data.
              </CardContent>
            </Card>
          ) : (
            data.needsYouToday.map((task) => (
              <Card
                key={task.id}
                className="transition hover:border-white/20"
              >
                <CardContent className="flex items-center justify-between gap-2.5 p-3.5">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="truncate text-sm font-semibold">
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
                    <p className="truncate text-xs text-zinc-400">
                      {task.subtext}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    {task.category === "OVERDUE_BAAKI" && (
                      <Button
                        size="sm"
                        onClick={() => openQuickCollect(task)}
                        className="h-9 px-2.5 text-xs"
                      >
                        <IndianRupee className="h-3.5 w-3.5" /> Collect
                      </Button>
                    )}
                    <a
                      href={`tel:${task.phone}`}
                      aria-label={`Call ${task.memberName}`}
                    >
                      <Button size="sm" variant="outline" className="h-9 w-9 p-0">
                        <Phone className="h-4 w-4 text-sky-400" />
                      </Button>
                    </a>
                    <a
                      href={buildManualWhatsAppLink(
                        task.phone,
                        task.whatsappPrefill
                      )}
                      target="_blank"
                      rel="noreferrer"
                      aria-label={`WhatsApp ${task.memberName}`}
                    >
                      <Button
                        size="sm"
                        className="h-9 bg-emerald-600 from-emerald-600 to-emerald-500 px-2.5"
                      >
                        <MessageCircle className="h-4 w-4" />
                      </Button>
                    </a>
                  </div>
                </CardContent>
              </Card>
            ))
          )}
        </section>
      </main>

      {/* 1-Tap Quick Collect Baaki Modal */}
      {collectTask && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-sm sm:items-center">
          <Card className="w-full max-w-md border-orange-500/30 bg-zinc-950">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">
                Collect Baaki — {collectTask.memberName}
              </CardTitle>
              <button
                onClick={() => setCollectTask(null)}
                className="rounded-lg p-1 text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </CardHeader>
            <CardContent className="space-y-3">
              {upiQr && collectMethod === "UPI_MANUAL" && (
                <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-zinc-900 p-3">
                  <img
                    src={upiQr}
                    alt="UPI QR"
                    className="h-24 w-24 rounded-lg bg-white p-1"
                  />
                  <div className="text-xs">
                    <div className="font-semibold text-white">
                      Scan &amp; Pay via UPI
                    </div>
                    <div className="text-zinc-400">{data.gym.upiId}</div>
                    <div className="mt-1 font-mono font-bold text-orange-400">
                      ₹{collectAmountRupees}
                    </div>
                  </div>
                </div>
              )}

              {collectError && (
                <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-2.5 text-xs text-red-300">
                  {collectError}
                </div>
              )}

              <form onSubmit={submitQuickCollect} className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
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
                      className="flex h-10 w-full rounded-xl border border-white/10 bg-zinc-900 px-2.5 text-xs"
                      value={collectMethod}
                      onChange={(e) =>
                        setCollectMethod(e.target.value as "UPI_MANUAL" | "CASH")
                      }
                    >
                      <option value="UPI_MANUAL">UPI (12-Digit UTR)</option>
                      <option value="CASH">Cash</option>
                    </select>
                  </div>
                </div>

                {collectMethod === "UPI_MANUAL" && (
                  <div>
                    <Label>12-Digit Bank/UPI UTR *</Label>
                    <Input
                      required
                      maxLength={12}
                      placeholder="Verify in bank app & enter 12 digits"
                      value={collectUtr}
                      onChange={(e) => setCollectUtr(e.target.value)}
                    />
                  </div>
                )}

                <Button type="submit" className="w-full" disabled={submitting}>
                  {submitting ? "Verifying..." : "Verify & Mark Settled"}
                </Button>
              </form>
            </CardContent>
          </Card>
        </div>
      )}

      <MobileNav slug={slug} />
    </div>
  );
}
