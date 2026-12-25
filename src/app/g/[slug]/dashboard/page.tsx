"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import type { DashboardPayload, MembershipPlan } from "@/types/domain";
import { MobileOwnerDashboard } from "@/components/gym/MobileOwnerDashboard";
import { Button } from "@/components/ui/primitives";

export default function GymDashboardPage() {
  const { slug } = useParams<{ slug: string }>();
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [loading, setLoading] = useState(true);
  const [automationToast, setAutomationToast] = useState<string | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const [res, memRes] = await Promise.all([
        fetch(`/api/gyms/${slug}/dashboard`, { cache: "no-store" }),
        fetch(`/api/gyms/${slug}/members`, { cache: "no-store" }),
      ]);
      if (res.ok) {
        setData((await res.json()) as DashboardPayload);
      }
      if (memRes.ok) {
        const m = (await memRes.json()) as { plans?: MembershipPlan[] };
        setPlans(m.plans ?? []);
      }
    } finally {
      setLoading(false);
    }
  }, [slug]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  async function handleWipeDemo() {
    if (!data) return;
    if (
      !window.confirm(
        "Wipe all pre-seeded demo members, payments, and check-ins? You can reload demo data anytime."
      )
    ) {
      return;
    }
    const res = await fetch(`/api/admin/gyms/${data.gym.id}/demo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "RESET" }),
    });
    if (res.ok) {
      setAutomationToast("Demo data wiped cleanly. Ready for live onboarding!");
      await loadDashboard();
    }
  }

  async function handleSeedDemo() {
    if (!data) return;
    const res = await fetch(`/api/admin/gyms/${data.gym.id}/demo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "SEED" }),
    });
    if (res.ok) {
      setAutomationToast(
        "Realistic Indian gym demo data loaded (Cash, UPI, Razorpay, Baaki dues & Rush Hour attendance)."
      );
      await loadDashboard();
    }
  }

  if (loading && !data) {
    return (
      <div className="mx-auto max-w-xl p-6 text-sm text-zinc-400">
        Loading gym cockpit...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-xl space-y-4 p-6">
        <p className="text-sm text-red-400">Gym &quot;{slug}&quot; not found.</p>
        <Link href="/admin/gyms/new">
          <Button>Provision New Gym</Button>
        </Link>
      </div>
    );
  }

  return (
    <MobileOwnerDashboard
      slug={slug}
      data={data}
      plans={plans}
      automationToast={automationToast}
      onResetDummyDemo={handleSeedDemo}
      onRefresh={loadDashboard}
    />
  );
}
