"use client";

import { useCallback, useEffect, useState } from "react";
import type { DashboardPayload, MembershipPlan } from "@/types/domain";
import { MobileOwnerDashboard } from "@/components/gym/MobileOwnerDashboard";

const DEMO_SLUG = "iron-pulse-fitness";

export default function HomePage() {
  const [data, setData] = useState<DashboardPayload | null>(null);
  const [plans, setPlans] = useState<MembershipPlan[]>([]);
  const [toast, setToast] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    const [dashRes, memRes] = await Promise.all([
      fetch(`/api/gyms/${DEMO_SLUG}/dashboard`, { cache: "no-store" }),
      fetch(`/api/gyms/${DEMO_SLUG}/members`, { cache: "no-store" }),
    ]);
    if (dashRes.ok) {
      setData((await dashRes.json()) as DashboardPayload);
    }
    if (memRes.ok) {
      const m = (await memRes.json()) as { plans?: MembershipPlan[] };
      setPlans(m.plans ?? []);
    }
  }, []);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  async function handleResetDummyDemo() {
    const res = await fetch("/api/demo/reset", { method: "POST" });
    if (res.ok) {
      setToast("Dummy demo data reset to fresh 12 Iron Pulse Fitness profiles!");
      await loadAll();
    }
  }

  if (!data) {
    return (
      <div className="mx-auto max-w-xl p-6 text-sm text-zinc-400">
        Loading Iron Pulse Fitness Demo Cockpit...
      </div>
    );
  }

  return (
    <MobileOwnerDashboard
      slug={DEMO_SLUG}
      data={data}
      plans={plans}
      automationToast={toast}
      onResetDummyDemo={handleResetDummyDemo}
      onRefresh={loadAll}
    />
  );
}
