"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import QRCode from "qrcode";
import {
  Ban,
  CheckCircle2,
  Link2,
  MessageCircle,
  Printer,
  QrCode,
  Receipt,
  ShieldAlert,
  Webhook,
  X,
} from "lucide-react";
import type { Gym, Member, Payment } from "@/types/domain";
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

export default function PaymentsPage() {
  const { slug } = useParams<{ slug: string }>();
  const [gym, setGym] = useState<Gym | null>(null);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [dueMembers, setDueMembers] = useState<Member[]>([]);
  const [selectedMemberId, setSelectedMemberId] = useState("");
  const [amountRupees, setAmountRupees] = useState("1200");
  const [method, setMethod] = useState<"UPI_MANUAL" | "CASH">("UPI_MANUAL");
  const [utrNumber, setUtrNumber] = useState("");
  const [upiQrDataUrl, setUpiQrDataUrl] = useState<string | null>(null);
  const [rzpLink, setRzpLink] = useState<{ url: string; linkId: string } | null>(
    null
  );
  const [activeReceipt, setActiveReceipt] = useState<Payment | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const res = await fetch(`/api/gyms/${slug}/payments`, { cache: "no-store" });
    if (res.ok) {
      const data = (await res.json()) as {
        gym: Gym;
        payments: Payment[];
        dueMembers: Member[];
      };
      setGym(data.gym);
      setPayments(data.payments);
      setDueMembers(data.dueMembers);
      if (!selectedMemberId && data.dueMembers[0]) {
        setSelectedMemberId(data.dueMembers[0].id);
        setAmountRupees(String(data.dueMembers[0].stillDuePaise / 100));
      }
    }
  }, [slug, selectedMemberId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    if (!gym?.upiId) return;
    const paise = Number(amountRupees) > 0 ? toPaise(amountRupees) : 100_000;
    const uri = buildUpiDeepLink({
      upiId: gym.upiId,
      payeeName: gym.upiPayeeName ?? gym.name,
      amountPaise: paise,
      transactionNote: `${gym.name} Membership`,
    });
    QRCode.toDataURL(uri, { width: 180, margin: 1 })
      .then(setUpiQrDataUrl)
      .catch(() => {});
  }, [gym, amountRupees]);

  async function handleManualCollect(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setToast(null);
    const res = await fetch(`/api/gyms/${slug}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "MANUAL_VERIFY",
        memberId: selectedMemberId,
        amountPaise: toPaise(amountRupees),
        method,
        utrNumber: method === "UPI_MANUAL" ? utrNumber : undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error ?? "Failed to record payment");
      return;
    }
    setToast(
      `Verified & recorded ${formatINR(data.payment.amountPaise)} (${data.payment.receiptNumber})`
    );
    setActiveReceipt(data.payment);
    setUtrNumber("");
    await loadData();
  }

  async function handleGenerateRazorpayLink() {
    if (!selectedMemberId) return;
    setError(null);
    setToast(null);
    const res = await fetch(`/api/gyms/${slug}/payments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        mode: "RAZORPAY_LINK",
        memberId: selectedMemberId,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error);
      return;
    }
    setRzpLink({
      url: data.paymentLinkUrl,
      linkId: data.invoice.razorpayPaymentLinkId,
    });
    setToast(`Razorpay link created: ${data.paymentLinkUrl}`);
  }

  async function handleSimulateRazorpayWebhook() {
    if (!rzpLink) return;
    const eventId = `evt_sim_${rzpLink.linkId}`;
    const res = await fetch(`/api/webhooks/razorpay`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-razorpay-event-id": eventId,
      },
      body: JSON.stringify({
        event: "payment.captured",
        payload: {
          payment_link: {
            entity: {
              id: rzpLink.linkId,
              amount_paid: toPaise(amountRupees || "1200"),
            },
          },
          payment: {
            entity: {
              id: `pay_sim_${Date.now()}`,
              amount: toPaise(amountRupees || "1200"),
            },
          },
        },
      }),
    });
    const data = await res.json();
    setToast(
      data.duplicate
        ? "Idempotency check: duplicate webhook event safely ignored!"
        : `Razorpay payment captured! Receipt: ${data.receiptNumber}`
    );
    await loadData();
  }

  async function handleVoidPayment(paymentId: string) {
    const reason = window.prompt(
      "Staff Accountability: Enter mandatory reason to VOID this payment (min 5 chars):"
    );
    if (!reason) return;
    setError(null);
    const res = await fetch(`/api/gyms/${slug}/payments/${paymentId}/void`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        newStatus: "VOIDED",
        reason,
        actorRole: "GYM_STAFF",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error);
      return;
    }
    setToast(`Payment voided & recorded in immutable audit_logs.`);
    await loadData();
  }

  function receiptWhatsAppText(p: Payment): string {
    return [
      `🧾 *Payment Receipt — ${gym?.name ?? "Gym"}*`,
      `Receipt No: ${p.receiptNumber}`,
      `Member: ${p.memberName ?? "Member"}`,
      `Amount Paid: ${formatINR(p.amountPaise)}`,
      `Method: ${p.method}${p.utrNumber ? ` (UTR: ${p.utrNumber})` : ""}`,
      gym?.gstin ? `GSTIN: ${gym.gstin}` : "",
      `Status: VERIFIED ✅`,
      ``,
      `Thank you for training with us! 💪`,
    ]
      .filter(Boolean)
      .join("\n");
  }

  return (
    <div className="min-h-screen pb-24">
      <header className="no-print sticky top-0 z-30 border-b border-white/10 bg-[#06070a]/90 backdrop-blur-xl">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <div>
            <h1 className="text-base font-bold">Payments &amp; Anti-Fraud Hisaab</h1>
            <p className="text-xs text-zinc-400">
              12-Digit UTR Gate • Branded GST Receipts
            </p>
          </div>
          <Badge variant="default">PAISE SAFE</Badge>
        </div>
      </header>

      <main className="no-print mx-auto max-w-xl space-y-4 px-4 py-4">
        {toast && (
          <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{toast}</span>
          </div>
        )}
        {error && (
          <div className="flex items-center gap-2 rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <QrCode className="h-4 w-4 text-orange-400" /> Collect Baaki / Fee
              (Anti-Fraud UTR Gate)
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-200">
              Anti-Fraud Rule: Never approve from member screenshots. Staff must
              verify in the gym&apos;s UPI/bank app and enter the unique{" "}
              <strong>12-digit UTR</strong>.
            </div>

            <div className="flex items-center gap-4 rounded-xl border border-purple-500/30 bg-purple-950/20 p-3">
              <img
                src="/assets/phonepe-qr.jpg"
                alt="PhonePe Merchant QR GANESH AGARWAL"
                className="h-44 w-28 shrink-0 rounded-lg bg-black object-contain p-0.5 shadow"
              />
              <div className="space-y-1 text-xs">
                <div className="font-bold text-white">PhonePe Merchant QR</div>
                <div className="font-semibold text-purple-300">
                  {gym?.upiPayeeName ?? "GANESH AGARWAL"}
                </div>
                <div className="text-zinc-400">
                  UPI ID: <code>{gym?.upiId ?? "ganeshagarwal@ybl"}</code>
                </div>
                <div className="font-mono text-sm font-bold text-emerald-400">
                  Amount: ₹{amountRupees || "0"}
                </div>
              </div>
            </div>

            <form onSubmit={handleManualCollect} className="space-y-3">
              <div>
                <Label>Member with Pending Baaki ({dueMembers.length})</Label>
                <select
                  className="flex h-10 w-full rounded-xl border border-white/10 bg-zinc-950/70 px-3 text-xs"
                  value={selectedMemberId}
                  onChange={(e) => {
                    setSelectedMemberId(e.target.value);
                    const m = dueMembers.find((d) => d.id === e.target.value);
                    if (m) setAmountRupees(String(m.stillDuePaise / 100));
                  }}
                >
                  {dueMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.fullName} — {formatINR(m.stillDuePaise)} due
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <Label>Amount (₹)</Label>
                  <Input
                    type="number"
                    min="1"
                    required
                    value={amountRupees}
                    onChange={(e) => setAmountRupees(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Method</Label>
                  <select
                    className="flex h-10 w-full rounded-xl border border-white/10 bg-zinc-950/70 px-2 text-xs"
                    value={method}
                    onChange={(e) =>
                      setMethod(e.target.value as "UPI_MANUAL" | "CASH")
                    }
                  >
                    <option value="UPI_MANUAL">UPI (12-Digit UTR)</option>
                    <option value="CASH">Cash</option>
                  </select>
                </div>
              </div>

              {method === "UPI_MANUAL" && (
                <div>
                  <Label>12-Digit UTR / Reference Number *</Label>
                  <Input
                    required
                    maxLength={12}
                    placeholder="e.g. 412345678988"
                    value={utrNumber}
                    onChange={(e) => setUtrNumber(e.target.value)}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2">
                <Button type="submit" disabled={!selectedMemberId}>
                  Verify &amp; Mark Paid
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleGenerateRazorpayLink}
                  disabled={!selectedMemberId}
                >
                  <Link2 className="h-3.5 w-3.5" /> Razorpay Link
                </Button>
              </div>
            </form>

            {rzpLink && (
              <div className="flex items-center justify-between gap-2 rounded-xl border border-orange-500/40 bg-orange-500/10 p-2.5 text-xs">
                <div className="truncate">
                  Link: <code>{rzpLink.url}</code>
                </div>
                <Button
                  size="sm"
                  variant="default"
                  onClick={handleSimulateRazorpayWebhook}
                >
                  <Webhook className="h-3.5 w-3.5" /> Simulate Webhook
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <section className="space-y-2.5">
          <h2 className="text-sm font-semibold">
            Settled Ledger ({payments.length})
          </h2>
          {payments.map((p) => (
            <Card key={p.id}>
              <CardContent className="flex items-center justify-between gap-2 p-3.5">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold">
                      {p.memberName}
                    </span>
                    <Badge
                      variant={p.status === "VERIFIED" ? "success" : "danger"}
                    >
                      {p.status}
                    </Badge>
                  </div>
                  <div className="truncate text-xs text-zinc-400">
                    {p.method} • {p.receiptNumber}
                    {p.utrNumber ? ` • UTR ${p.utrNumber}` : ""}
                  </div>
                  {p.voidReason && (
                    <div className="text-[11px] text-red-400">
                      Void Reason: {p.voidReason}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <span className="font-mono text-sm font-bold tabular-nums">
                    {formatINR(p.amountPaise)}
                  </span>
                  {p.status === "VERIFIED" && (
                    <>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setActiveReceipt(p)}
                        title="View / Share GST Receipt"
                      >
                        <Receipt className="h-4 w-4 text-emerald-400" />
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleVoidPayment(p.id)}
                        title="Void with mandatory audit reason"
                      >
                        <Ban className="h-4 w-4 text-red-400" />
                      </Button>
                    </>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </section>
      </main>

      {/* Branded Printable & Shareable GST Receipt Modal */}
      {activeReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 text-zinc-900 shadow-2xl">
            <div className="flex items-start justify-between border-b border-zinc-200 pb-3">
              <div>
                <div className="text-lg font-extrabold tracking-tight">
                  {gym?.name ?? "VyayamOS Gym"}
                </div>
                <div className="text-xs text-zinc-500">
                  {gym?.fullAddress}
                </div>
                {gym?.gstin && (
                  <div className="mt-0.5 font-mono text-[11px] text-zinc-600">
                    GSTIN: {gym.gstin}
                  </div>
                )}
              </div>
              <button
                onClick={() => setActiveReceipt(null)}
                className="no-print rounded-lg p-1 text-zinc-400 hover:bg-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="my-4 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-zinc-500">Receipt No</span>
                <span className="font-mono font-semibold">
                  {activeReceipt.receiptNumber}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Member Name</span>
                <span className="font-semibold">
                  {activeReceipt.memberName}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-zinc-500">Payment Mode</span>
                <span className="font-semibold">{activeReceipt.method}</span>
              </div>
              {activeReceipt.utrNumber && (
                <div className="flex justify-between">
                  <span className="text-zinc-500">Bank UTR Ref</span>
                  <span className="font-mono font-semibold">
                    {activeReceipt.utrNumber}
                  </span>
                </div>
              )}
              <div className="flex justify-between">
                <span className="text-zinc-500">Settled At</span>
                <span>
                  {new Date(activeReceipt.verifiedAt).toLocaleString("en-IN")}
                </span>
              </div>
            </div>

            <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-4 py-3 text-emerald-950">
              <span className="text-xs font-semibold uppercase tracking-wide">
                Amount Received
              </span>
              <span className="font-mono text-xl font-extrabold tabular-nums">
                {formatINR(activeReceipt.amountPaise)}
              </span>
            </div>

            <div className="no-print mt-4 grid grid-cols-2 gap-2">
              <Button
                type="button"
                variant="outline"
                className="border-zinc-300 text-zinc-800 hover:bg-zinc-100"
                onClick={() => window.print()}
              >
                <Printer className="h-4 w-4" /> Print / PDF
              </Button>
              <a
                href={buildManualWhatsAppLink(
                  gym?.ownerPhone ?? "+919826000001",
                  receiptWhatsAppText(activeReceipt)
                )}
                target="_blank"
                rel="noreferrer"
              >
                <Button className="w-full bg-emerald-600 from-emerald-600 to-emerald-500">
                  <MessageCircle className="h-4 w-4" /> Share WhatsApp
                </Button>
              </a>
            </div>
          </div>
        </div>
      )}

      <MobileNav slug={slug} />
    </div>
  );
}
