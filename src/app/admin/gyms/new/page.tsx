"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Building2,
  CheckCircle2,
  ExternalLink,
  RotateCcw,
  Sparkles,
} from "lucide-react";
import type { Gym } from "@/types/domain";
import { sanitizeSlug } from "@/lib/slugs";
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

export default function NewGymProvisioningPage() {
  const [gyms, setGyms] = useState<Gym[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [desiredSlug, setDesiredSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const [city, setCity] = useState("Indore");
  const [country, setCountry] = useState("India");
  const [fullAddress, setFullAddress] = useState("");
  const [ownerName, setOwnerName] = useState("");
  const [ownerPhone, setOwnerPhone] = useState("+91");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [initialPassword, setInitialPassword] = useState("GymOwner@2026");
  const [gstin, setGstin] = useState("");
  const [upiId, setUpiId] = useState("");
  const [brandColor, setBrandColor] = useState("#f97316");
  const [tagline, setTagline] = useState("Train Heavy. Zero Leakages.");
  const [isDemoMode, setIsDemoMode] = useState(true);

  async function refreshGyms() {
    const res = await fetch("/api/admin/gyms");
    if (res.ok) {
      const data = (await res.json()) as { gyms: Gym[] };
      setGyms(data.gyms);
    }
  }

  useEffect(() => {
    refreshGyms().catch(() => {});
  }, []);

  function handleNameChange(val: string) {
    setName(val);
    if (!slugTouched) {
      setDesiredSlug(sanitizeSlug(val));
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    setSuccessMsg(null);

    try {
      const res = await fetch("/api/admin/gyms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          desiredSlug,
          city,
          country,
          fullAddress,
          ownerName,
          ownerPhone,
          ownerEmail,
          initialPassword,
          gstin,
          upiId,
          brandColor,
          tagline,
          isDemoMode,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Failed to provision gym");
      } else {
        setSuccessMsg(
          `Provisioned "${data.gym.name}" at /g/${data.gym.slug}/dashboard with ${data.plansCount} Indian plans!`
        );
        setName("");
        setDesiredSlug("");
        setSlugTouched(false);
        setFullAddress("");
        setOwnerName("");
        setOwnerPhone("+91");
        setOwnerEmail("");
        setGstin("");
        setUpiId("");
        await refreshGyms();
      }
    } catch {
      setError("Network error while provisioning gym");
    } finally {
      setLoading(false);
    }
  }

  async function handleDemoAction(gymId: string, action: "RESET" | "SEED") {
    const res = await fetch(`/api/admin/gyms/${gymId}/demo`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    if (res.ok) {
      await refreshGyms();
    }
  }

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-6 pb-16">
      <div className="flex items-center justify-between">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" /> Back to Portal
        </Link>
        <Badge>AGENCY SUPER ADMIN</Badge>
      </div>

      <header className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">
          One-Click White-Label Gym Provisioning
        </h1>
        <p className="text-sm text-muted-foreground">
          Auto-seeds Monthly, Quarterly, Half-Yearly &amp; Annual INR plans,
          validates slug collisions (e.g. city suffix), and optionally fills
          realistic Indian demo data for owner pitches.
        </p>
      </header>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="lg:col-span-3">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Building2 className="h-4 w-4 text-primary" /> New Gym Tenant
            </CardTitle>
          </CardHeader>
          <CardContent>
            <form onSubmit={handleSubmit} className="space-y-4">
              {error && (
                <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                  {error}
                </div>
              )}
              {successMsg && (
                <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{successMsg}</span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Gym Name *</Label>
                  <Input
                    required
                    placeholder="e.g. Iron Temple Fitness"
                    value={name}
                    onChange={(e) => handleNameChange(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Web Address Slug * (/g/slug)</Label>
                  <Input
                    required
                    placeholder="iron-temple"
                    value={desiredSlug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setDesiredSlug(sanitizeSlug(e.target.value));
                    }}
                  />
                  <p className="text-[11px] text-muted-foreground">
                    Route preview: <code>/g/{desiredSlug || "your-gym"}</code>
                  </p>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>City *</Label>
                  <Input
                    required
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Country *</Label>
                  <Input
                    required
                    value={country}
                    onChange={(e) => setCountry(e.target.value)}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label>Full Address *</Label>
                <Input
                  required
                  placeholder="2nd Floor, Vijay Nagar Square, Indore, MP"
                  value={fullAddress}
                  onChange={(e) => setFullAddress(e.target.value)}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Owner Name *</Label>
                  <Input
                    required
                    placeholder="Vikram Chauhan"
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Owner Mobile (with +91) *</Label>
                  <Input
                    required
                    placeholder="+919826012345"
                    value={ownerPhone}
                    onChange={(e) => setOwnerPhone(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>Owner Email (optional)</Label>
                  <Input
                    type="email"
                    placeholder="owner@gym.in"
                    value={ownerEmail}
                    onChange={(e) => setOwnerEmail(e.target.value)}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Initial Password *</Label>
                  <Input
                    type="password"
                    required
                    value={initialPassword}
                    onChange={(e) => setInitialPassword(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>GSTIN (optional)</Label>
                  <Input
                    placeholder="23AABCU9603R1ZM"
                    value={gstin}
                    onChange={(e) => setGstin(e.target.value.toUpperCase())}
                  />
                </div>
                <div className="space-y-1">
                  <Label>Gym UPI ID (optional)</Label>
                  <Input
                    placeholder="irontemple@okicici"
                    value={upiId}
                    onChange={(e) => setUpiId(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label>White-Label Brand Color</Label>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      value={brandColor}
                      onChange={(e) => setBrandColor(e.target.value)}
                      className="h-10 w-12 cursor-pointer rounded-lg border border-white/10 bg-transparent p-0.5"
                    />
                    <Input
                      value={brandColor}
                      onChange={(e) => setBrandColor(e.target.value)}
                    />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label>Brand Tagline</Label>
                  <Input
                    value={tagline}
                    onChange={(e) => setTagline(e.target.value)}
                  />
                </div>
              </div>

              <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-background/60 p-3">
                <input
                  type="checkbox"
                  checked={isDemoMode}
                  onChange={(e) => setIsDemoMode(e.target.checked)}
                  className="mt-1 h-4 w-4 accent-orange-500"
                />
                <div className="text-xs">
                  <div className="flex items-center gap-1.5 font-semibold text-foreground">
                    <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                    Enable Pitch Demo Mode (Pre-seed Realistic Indian Data)
                  </div>
                  <p className="text-muted-foreground">
                    Fills 14 members, Baaki dues, UPI UTR logs, and 7-day rush-hour
                    attendance. Wipe cleanly in 1 click when the owner signs up.
                  </p>
                </div>
              </label>

              <Button type="submit" className="w-full" size="lg" disabled={loading}>
                {loading ? "Provisioning Tenant..." : "Provision Gym & Seed Plans"}
              </Button>
            </form>
          </CardContent>
        </Card>

        <div className="space-y-4 lg:col-span-2">
          <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Provisioned Gyms ({gyms.length})
          </h2>
          {gyms.map((gym) => (
            <Card key={gym.id}>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold">{gym.name}</div>
                    <div className="text-xs text-muted-foreground">
                      {gym.city} • /g/{gym.slug}
                    </div>
                  </div>
                  <Badge variant={gym.isDemoMode ? "warning" : "success"}>
                    {gym.isDemoMode ? "DEMO" : "LIVE"}
                  </Badge>
                </div>

                <div className="text-xs text-muted-foreground">
                  Owner: {gym.ownerName} ({gym.ownerPhone})
                </div>

                <div className="flex flex-wrap gap-2">
                  <Link href={`/g/${gym.slug}/dashboard`}>
                    <Button size="sm" variant="default">
                      Dashboard <ExternalLink className="h-3 w-3" />
                    </Button>
                  </Link>
                  {gym.isDemoMode ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => handleDemoAction(gym.id, "RESET")}
                    >
                      <RotateCcw className="h-3 w-3" /> Wipe Demo Data
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleDemoAction(gym.id, "SEED")}
                    >
                      <Sparkles className="h-3 w-3" /> Re-seed Demo
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      </div>
    </main>
  );
}
