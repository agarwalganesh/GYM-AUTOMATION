"use client";

import { useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  Bot,
  Calculator,
  CheckCircle2,
  Dumbbell,
  IndianRupee,
  QrCode,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { Gym } from "@/types/domain";
import { formatINR } from "@/lib/currency";
import { Badge, Button, Card, CardContent, CardHeader, CardTitle } from "@/components/ui/primitives";

export function SalesPitchLanding({ gyms }: { gyms: Gym[] }) {
  const [members, setMembers] = useState(220);
  const [avgFeeRupees, setAvgFeeRupees] = useState(1400);

  // Conservative recovery model: ~8% late/missed renewals + 4 saved leads/mo + reduced baaki leakage
  const recoveredMonthlyPaise = Math.round(
    (members * 0.08 * avgFeeRupees + 4 * avgFeeRupees) * 100
  );
  const primaryGym = gyms[0];

  return (
    <main className="mx-auto max-w-4xl space-y-8 px-4 py-8 pb-16">
      {/* Top Navbar */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-lg shadow-orange-500/25">
            <Dumbbell className="h-5 w-5" />
          </div>
          <div>
            <div className="text-sm font-extrabold tracking-tight">VyayamOS</div>
            <div className="text-[11px] text-zinc-400">White-Label Gym CRM</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Link href="/admin/gyms/new">
            <Button size="sm" variant="secondary">
              Agency Portal
            </Button>
          </Link>
          {primaryGym && (
            <Link href={`/g/${primaryGym.slug}/dashboard`}>
              <Button size="sm">
                Live Demo <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </Link>
          )}
        </div>
      </div>

      {/* Hero Pitch */}
      <section className="space-y-4">
        <Badge variant="default" className="gap-1.5 px-3 py-1">
          <Sparkles className="h-3 w-3" /> Made for Indian Gyms &amp; Fitness Agencies
        </Badge>
        <h1 className="text-3xl font-extrabold leading-tight tracking-tight sm:text-5xl">
          Stop Losing{" "}
          <span className="bg-gradient-to-r from-orange-400 to-amber-300 bg-clip-text text-transparent">
            {formatINR(recoveredMonthlyPaise)}/mo
          </span>{" "}
          to Unpaid Baaki &amp; Missed Renewals.
        </h1>
        <p className="max-w-2xl text-sm text-zinc-400 sm:text-base">
          Launch a white-label Gym App in 60 seconds. Includes WhatsApp 24/7
          Lead Bot, 9 PM Daily Hisaab, 12-Digit UTR Anti-Fraud, Razorpay
          auto-renewals, and Basement Offline QR Check-In.
        </p>

        <div className="flex flex-wrap gap-3 pt-1">
          {primaryGym && (
            <>
              <Link href={`/g/${primaryGym.slug}/dashboard`}>
                <Button size="lg">
                  Open Owner Cockpit <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
              <Link href={`/g/${primaryGym.slug}/whatsapp`}>
                <Button size="lg" variant="secondary">
                  <Bot className="h-4 w-4 text-emerald-400" /> Try WhatsApp Bot Live
                </Button>
              </Link>
            </>
          )}
        </div>
      </section>

      {/* Interactive ROI & Leakage Calculator */}
      <Card className="border-orange-500/25 bg-gradient-to-br from-zinc-900/90 to-orange-950/20">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Calculator className="h-4 w-4 text-orange-400" />
            Live Sales Pitch ROI Calculator
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-6 sm:grid-cols-2">
          <div className="space-y-4">
            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-zinc-400">Active Gym Members</span>
                <span className="font-mono font-bold text-white">{members}</span>
              </div>
              <input
                type="range"
                min={50}
                max={800}
                step={10}
                value={members}
                onChange={(e) => setMembers(Number(e.target.value))}
                className="w-full accent-orange-500"
              />
            </div>

            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-zinc-400">Avg. Monthly Fee (₹)</span>
                <span className="font-mono font-bold text-white">
                  ₹{avgFeeRupees.toLocaleString("en-IN")}
                </span>
              </div>
              <input
                type="range"
                min={600}
                max={4000}
                step={100}
                value={avgFeeRupees}
                onChange={(e) => setAvgFeeRupees(Number(e.target.value))}
                className="w-full accent-orange-500"
              />
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-2xl border border-emerald-500/25 bg-emerald-500/10 p-4">
            <div>
              <div className="text-xs font-medium text-emerald-300">
                Estimated Monthly Revenue Recovered
              </div>
              <div className="mt-1 font-mono text-3xl font-extrabold text-emerald-400 tabular-nums">
                {formatINR(recoveredMonthlyPaise)}
              </div>
            </div>
            <ul className="mt-3 space-y-1 text-xs text-zinc-300">
              <li className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                T-15 / T-7 / T-3 / T-0 automated Razorpay renewal links
              </li>
              <li className="flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                Zero fake UPI screenshot fraud (12-digit UTR check)
              </li>
            </ul>
          </div>
        </CardContent>
      </Card>

      {/* Feature / Pitch Cards */}
      <section className="grid gap-4 sm:grid-cols-2">
        <Link href="/admin/gyms/new" className="group">
          <Card className="h-full transition hover:border-orange-500/50">
            <CardHeader>
              <div className="flex items-center justify-between">
                <ShieldCheck className="h-6 w-6 text-orange-400" />
                <Badge>AGENCY PORTAL</Badge>
              </div>
              <CardTitle className="pt-2 text-base">
                1-Click White-Label Onboarding
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs text-zinc-400">
              <p>
                Provision any local gym with custom slug, brand accent color,
                4 Indian plans, and Pitch Demo Mode (wipe cleanly in 1 click).
              </p>
              <div className="inline-flex items-center gap-1 font-semibold text-orange-400 group-hover:underline">
                Onboard New Gym <ArrowRight className="h-3.5 w-3.5" />
              </div>
            </CardContent>
          </Card>
        </Link>

        {primaryGym && (
          <Link href={`/g/${primaryGym.slug}/whatsapp`} className="group">
            <Card className="h-full transition hover:border-emerald-500/50">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <Bot className="h-6 w-6 text-emerald-400" />
                  <Badge variant="success">24/7 BOT</Badge>
                </div>
                <CardTitle className="pt-2 text-base">
                  Live WhatsApp Phone Simulator
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-zinc-400">
                <p>
                  Demo the 24/7 Lead Auto-Responder, T-3/T-0 Renewal Templates,
                  and 9:00 PM Daily Hisaab inside a realistic WhatsApp phone UI.
                </p>
                <div className="inline-flex items-center gap-1 font-semibold text-emerald-400 group-hover:underline">
                  Launch WhatsApp Phone <ArrowRight className="h-3.5 w-3.5" />
                </div>
              </CardContent>
            </Card>
          </Link>
        )}

        {primaryGym && (
          <Link href={`/g/${primaryGym.slug}/payments`} className="group">
            <Card className="h-full transition hover:border-sky-500/50">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <IndianRupee className="h-6 w-6 text-sky-400" />
                  <Badge variant="muted">ANTI-FRAUD</Badge>
                </div>
                <CardTitle className="pt-2 text-base">
                  UPI UTR Gate &amp; Branded GST Receipts
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-zinc-400">
                <p>
                  Dynamic NPCI QR, strict 12-digit UTR uniqueness, immutable
                  staff void logs, and printable/WhatsApp-shareable GST receipts.
                </p>
                <div className="inline-flex items-center gap-1 font-semibold text-sky-400 group-hover:underline">
                  Open Payments &amp; Receipts <ArrowRight className="h-3.5 w-3.5" />
                </div>
              </CardContent>
            </Card>
          </Link>
        )}

        {primaryGym && (
          <Link href={`/g/${primaryGym.slug}/checkin`} className="group">
            <Card className="h-full transition hover:border-amber-500/50">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <QrCode className="h-6 w-6 text-amber-400" />
                  <Badge variant="warning">INDEXEDDB</Badge>
                </div>
                <CardTitle className="pt-2 text-base">
                  Basement Offline QR Check-In Kiosk
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2 text-xs text-zinc-400">
                <p>
                  Queues check-ins locally in IndexedDB when basement 4G drops
                  and syncs idempotently with instant Baaki/Expiry desk alerts.
                </p>
                <div className="inline-flex items-center gap-1 font-semibold text-amber-400 group-hover:underline">
                  Open QR Kiosk <ArrowRight className="h-3.5 w-3.5" />
                </div>
              </CardContent>
            </Card>
          </Link>
        )}
      </section>
    </main>
  );
}
