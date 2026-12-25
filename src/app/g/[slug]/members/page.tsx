"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import {
  MessageCircle,
  PauseCircle,
  Phone,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  UserPlus,
} from "lucide-react";
import type { GstMode, Gym, Member, MembershipPlan, PaymentMethod } from "@/types/domain";
import { calculatePlanBilling, formatINR, toPaise } from "@/lib/currency";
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

type FilterTab = "ALL" | "ACTIVE" | "EXPIRING_SOON" | "EXPIRED" | "FROZEN" | "LEAD" | "BAAKI";

export default function MembersPage() {
  const { slug } = useParams<{ slug: string }>();
  const [gym, setGym] = useState<Gym | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [filter, setFilter] = useState<FilterTab>("ALL");
  const [search, setSearch] = useState("");
  const [showEnroll, setShowEnroll] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Enroll form state
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("+91");
  const [planId, setPlanId] = useState("");
  const [joiningFeeRupees, setJoiningFeeRupees] = useState("500");
  const [gstMode, setGstMode] = useState<GstMode>("NONE");
  const [paidNowRupees, setPaidNowRupees] = useState("2000");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("UPI_MANUAL");
  const [utrNumber, setUtrNumber] = useState("");
  const [promisedDueDate, setPromisedDueDate] = useState("");

  const loadData = useCallback(async () => {
    const res = await fetch(`/api/gyms/${slug}/members`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as {
        gym: Gym;
        members: Member[];
        plans: MembershipPlan[];
      };
      setGym(data.gym);
      setMembers(data.members);
      setPlans(data.plans);
      if (!planId && data.plans[0]) setPlanId(data.plans[0].id);
    }
  }, [slug, planId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedPlan = plans.find((p) => p.id === planId) ?? plans[0];
  const billingPreview = selectedPlan
    ? calculatePlanBilling({
        planFeePaise: selectedPlan.feePaise,
        joiningFeePaise: toPaise(joiningFeeRupees || "0"),
        gstMode,
        gstPercent: selectedPlan.gstPercent,
      })
    : null;

  async function handleEnroll(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setToast(null);
    try {
      const res = await fetch(`/api/gyms/${slug}/members`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName,
          phone,
          planId: selectedPlan?.id,
          joiningFeePaise: toPaise(joiningFeeRupees || "0"),
          gstMode,
          paidNowPaise: toPaise(paidNowRupees || "0"),
          paymentMethod,
          utrNumber: paymentMethod === "UPI_MANUAL" ? utrNumber : undefined,
          promisedDueDate: promisedDueDate || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to enroll member");
        return;
      }
      setToast(
        `Enrolled ${data.member.fullName}! Plan ends ${data.member.planEndDate}. Still Due: ${formatINR(data.invoice.stillDuePaise)}`
      );
      setShowEnroll(false);
      setFullName("");
      setPhone("+91");
      setUtrNumber("");
      await loadData();
    } catch {
      setError("Network error while enrolling");
    }
  }

  async function handleFreezeToggle(member: Member) {
    setError(null);
    setToast(null);
    const isFrozen = member.status === "FROZEN";
    const freezeDays = isFrozen
      ? member.freezeDaysRequested ?? 7
      : Number(window.prompt("Freeze for how many days?", "14") ?? "0");
    if (!isFrozen && (!freezeDays || freezeDays <= 0)) return;

    const res = await fetch(`/api/gyms/${slug}/members/${member.id}/freeze`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: isFrozen ? "UNFREEZE" : "FREEZE",
        freezeDays,
        reason: isFrozen ? "Returned to gym" : "Travel / Medical pause",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error);
      return;
    }
    setToast(
      isFrozen
        ? `Unfrozen ${member.fullName} — plan_end_date shifted forward to ${data.member.planEndDate}`
        : `Frozen ${member.fullName} for ${freezeDays} days — expiry reminders paused`
    );
    await loadData();
  }

  async function handleQuickRenew(member: Member) {
    const plan = plans.find((p) => p.id === member.currentPlanId) ?? plans[0];
    if (!plan) return;
    const res = await fetch(`/api/gyms/${slug}/members/${member.id}/renew`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        planId: plan.id,
        paidNowPaise: plan.feePaise,
        paymentMethod: "CASH",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error);
      return;
    }
    setToast(
      `Renewed ${member.fullName} (${plan.name}): ${data.member.planStartDate} → ${data.member.planEndDate}`
    );
    await loadData();
  }

  const filtered = members.filter((m) => {
    const matchesSearch =
      !search ||
      m.fullName.toLowerCase().includes(search.toLowerCase()) ||
      m.phone.includes(search);
    if (!matchesSearch) return false;
    if (filter === "ALL") return true;
    if (filter === "BAAKI") return m.stillDuePaise > 0;
    return m.status === filter;
  });

  return (
    <div className="min-h-screen pb-24">
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <div>
            <h1 className="text-base font-bold">Members &amp; Leads</h1>
            <p className="text-xs text-muted-foreground">
              {gym?.name ?? slug} • {members.length} profiles
            </p>
          </div>
          <Button size="sm" onClick={() => setShowEnroll(!showEnroll)}>
            <Plus className="h-4 w-4" /> Add Member
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-4 px-4 py-4">
        {toast && (
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300">
            {toast}
          </div>
        )}
        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
            {error}
          </div>
        )}

        {showEnroll && (
          <Card className="border-primary/40">
            <CardHeader>
              <CardTitle className="flex items-center gap-2 text-sm">
                <UserPlus className="h-4 w-4 text-primary" /> Enroll Member
                (Partial Baaki &amp; GST Supported)
              </CardTitle>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleEnroll} className="space-y-3">
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <Label>Full Name</Label>
                    <Input
                      required
                      placeholder="Rohan Verma"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label>Mobile (+91)</Label>
                    <Input
                      required
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <Label>Plan</Label>
                    <select
                      className="flex h-10 w-full rounded-lg border border-input bg-background px-2 text-xs"
                      value={planId}
                      onChange={(e) => setPlanId(e.target.value)}
                    >
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({formatINR(p.feePaise)})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <Label>Joining Fee (₹)</Label>
                    <Input
                      type="number"
                      min="0"
                      value={joiningFeeRupees}
                      onChange={(e) => setJoiningFeeRupees(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label>GST Mode</Label>
                    <select
                      className="flex h-10 w-full rounded-lg border border-input bg-background px-2 text-xs"
                      value={gstMode}
                      onChange={(e) => setGstMode(e.target.value as GstMode)}
                    >
                      <option value="NONE">No GST</option>
                      <option value="INCLUSIVE">Inclusive (18%)</option>
                      <option value="EXCLUSIVE">Exclusive (+18%)</option>
                    </select>
                  </div>
                </div>

                {billingPreview && (
                  <div className="rounded-lg bg-secondary/60 p-2.5 text-xs">
                    <div className="flex justify-between">
                      <span>Total Billable:</span>
                      <span className="font-bold">
                        {formatINR(billingPreview.totalAmountPaise)}
                      </span>
                    </div>
                    <div className="flex justify-between text-muted-foreground">
                      <span>GST Component:</span>
                      <span>{formatINR(billingPreview.gstAmountPaise)}</span>
                    </div>
                    <div className="flex justify-between text-amber-400">
                      <span>Still Due (Baaki):</span>
                      <span>
                        {formatINR(
                          Math.max(
                            0,
                            billingPreview.totalAmountPaise -
                              toPaise(paidNowRupees || "0")
                          )
                        )}
                      </span>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <Label>Paid Now (₹)</Label>
                    <Input
                      type="number"
                      min="0"
                      value={paidNowRupees}
                      onChange={(e) => setPaidNowRupees(e.target.value)}
                    />
                  </div>
                  <div>
                    <Label>Method</Label>
                    <select
                      className="flex h-10 w-full rounded-lg border border-input bg-background px-2 text-xs"
                      value={paymentMethod}
                      onChange={(e) =>
                        setPaymentMethod(e.target.value as PaymentMethod)
                      }
                    >
                      <option value="UPI_MANUAL">Manual UPI (12-digit UTR)</option>
                      <option value="CASH">Cash</option>
                    </select>
                  </div>
                </div>

                {paymentMethod === "UPI_MANUAL" && (
                  <div>
                    <Label>12-Digit Bank/UPI UTR *</Label>
                    <Input
                      required
                      maxLength={12}
                      placeholder="e.g. 412345678999"
                      value={utrNumber}
                      onChange={(e) => setUtrNumber(e.target.value)}
                    />
                  </div>
                )}

                <div>
                  <Label>Promised Baaki Due Date (if partial)</Label>
                  <Input
                    type="date"
                    value={promisedDueDate}
                    onChange={(e) => setPromisedDueDate(e.target.value)}
                  />
                </div>

                <Button type="submit" className="w-full">
                  Confirm Enrollment
                </Button>
              </form>
            </CardContent>
          </Card>
        )}

        {/* Search & Status Filters */}
        <div className="space-y-2">
          <div className="relative">
            <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search name or +91 phone..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {(
              [
                "ALL",
                "BAAKI",
                "EXPIRING_SOON",
                "EXPIRED",
                "ACTIVE",
                "FROZEN",
                "LEAD",
              ] as FilterTab[]
            ).map((tab) => (
              <button
                key={tab}
                onClick={() => setFilter(tab)}
                className={`shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition ${
                  filter === tab
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-muted-foreground"
                }`}
              >
                {tab.replace("_", " ")}
              </button>
            ))}
          </div>
        </div>

        {/* Member Cards */}
        <div className="space-y-2.5">
          {filtered.map((m) => (
            <Card key={m.id}>
              <CardContent className="space-y-2.5 p-3.5">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-semibold">{m.fullName}</span>
                      <Badge
                        variant={
                          m.status === "ACTIVE"
                            ? "success"
                            : m.status === "EXPIRING_SOON"
                              ? "warning"
                              : m.status === "EXPIRED"
                                ? "danger"
                                : "muted"
                        }
                      >
                        {m.status}
                      </Badge>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {m.phone} • PIN: <code>{m.checkinPin}</code>
                    </div>
                  </div>
                  {m.stillDuePaise > 0 && (
                    <Badge variant="danger">
                      {formatINR(m.stillDuePaise)} Baaki
                    </Badge>
                  )}
                </div>

                {m.planName && (
                  <div className="text-xs text-muted-foreground">
                    {m.planName} • {m.planStartDate} → {m.planEndDate}
                  </div>
                )}

                {m.leadNotes && (
                  <div className="text-xs text-amber-300">{m.leadNotes}</div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <a href={`tel:${m.phone}`}>
                    <Button size="sm" variant="outline">
                      <Phone className="h-3.5 w-3.5" /> Call
                    </Button>
                  </a>
                  <a
                    href={buildManualWhatsAppLink(
                      m.phone,
                      `Namaste ${m.fullName}, message from ${gym?.name ?? "Gym"}.`
                    )}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <Button size="sm" variant="outline">
                      <MessageCircle className="h-3.5 w-3.5 text-emerald-400" />
                      WhatsApp
                    </Button>
                  </a>
                  {m.status !== "LEAD" && (
                    <>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => handleQuickRenew(m)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Renew
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleFreezeToggle(m)}
                      >
                        {m.status === "FROZEN" ? (
                          <>
                            <PlayCircle className="h-3.5 w-3.5 text-emerald-400" />{" "}
                            Unfreeze
                          </>
                        ) : (
                          <>
                            <PauseCircle className="h-3.5 w-3.5 text-sky-400" />{" "}
                            Freeze
                          </>
                        )}
                      </Button>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </main>

      <MobileNav slug={slug} />
    </div>
  );
}
