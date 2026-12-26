"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowRight, Dumbbell, Lock, Mail, Sparkles } from "lucide-react";
import {
  createSupabaseBrowserClient,
  isSupabaseConfigured,
} from "@/lib/supabase/client";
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

export default function LoginPage() {
  const router = useRouter();
  const supabaseReady = isSupabaseConfigured();
  const [roleTab, setRoleTab] = useState<"ADMIN" | "WORKER">("ADMIN");
  const [mode, setMode] = useState<"PASSWORD" | "MAGIC_LINK">("PASSWORD");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMessage(null);

    if (!supabaseReady) {
      setError(
        "Supabase Auth env vars are not configured yet. Use the Pitch Demo route below to preview."
      );
      return;
    }

    const supabase = createSupabaseBrowserClient();
    if (!supabase) return;

    setLoading(true);
    try {
      if (mode === "MAGIC_LINK") {
        const { error: otpErr } = await supabase.auth.signInWithOtp({
          email,
          options: { emailRedirectTo: `${window.location.origin}/` },
        });
        if (otpErr) throw otpErr;
        setMessage("Magic link sent! Check your inbox to sign in.");
      } else {
        const { error: signErr } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (signErr) throw signErr;
        const params = new URLSearchParams(window.location.search);
        router.push(params.get("next") ?? "/");
        router.refresh();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-6 flex flex-col items-center gap-2 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-orange-500 to-amber-500 text-white shadow-lg shadow-orange-500/25">
          <Dumbbell className="h-6 w-6" />
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight">VyayamOS Login</h1>
        <p className="text-xs text-zinc-400">
          Multi-Tenant Gym Owner, Staff &amp; Agency Portal
        </p>
        <Badge variant={supabaseReady ? "success" : "warning"}>
          {supabaseReady ? "SUPABASE AUTH ACTIVE" : "DEMO MODE (SUPABASE UNSET)"}
        </Badge>
      </div>

      <Card className="border-white/10">
        <CardHeader className="space-y-2 pb-2">
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-950 p-1">
            <button
              type="button"
              onClick={() => setRoleTab("ADMIN")}
              className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                roleTab === "ADMIN"
                  ? "bg-orange-500 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              Admin / Owner Login
            </button>
            <button
              type="button"
              onClick={() => setRoleTab("WORKER")}
              className={`rounded-lg py-1.5 text-xs font-semibold transition ${
                roleTab === "WORKER"
                  ? "bg-sky-600 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              Worker / Staff Login
            </button>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-zinc-900/80 p-1">
            <button
              type="button"
              onClick={() => setMode("PASSWORD")}
              className={`rounded-lg py-1 text-[11px] font-semibold transition ${
                mode === "PASSWORD"
                  ? "bg-zinc-700 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              Email + Password
            </button>
            <button
              type="button"
              onClick={() => setMode("MAGIC_LINK")}
              className={`rounded-lg py-1 text-[11px] font-semibold transition ${
                mode === "MAGIC_LINK"
                  ? "bg-zinc-700 text-white"
                  : "text-zinc-400 hover:text-white"
              }`}
            >
              Magic Link
            </button>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {error && (
            <div className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
              {error}
            </div>
          )}
          {message && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-300">
              {message}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1">
              <Label className="flex items-center gap-1.5">
                <Mail className="h-3.5 w-3.5" /> Work Email
              </Label>
              <Input
                type="email"
                required
                placeholder="owner@ironpulse.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            {mode === "PASSWORD" && (
              <div className="space-y-1">
                <Label className="flex items-center gap-1.5">
                  <Lock className="h-3.5 w-3.5" /> Password
                </Label>
                <Input
                  type="password"
                  required
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
            )}

            <Button type="submit" className="w-full" size="lg" disabled={loading}>
              {loading
                ? "Signing in..."
                : mode === "MAGIC_LINK"
                  ? "Send Magic Login Link"
                  : "Sign In to Gym Cockpit"}
              <ArrowRight className="h-4 w-4" />
            </Button>
          </form>

          <div className="space-y-2 border-t border-white/10 pt-3">
            <Link
              href={roleTab === "ADMIN" ? "/demo-gym" : "/g/iron-pulse-fitness/checkin"}
              className="block"
            >
              <Button variant="secondary" className="w-full gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-amber-400" />
                {roleTab === "ADMIN"
                  ? "Enter Admin Demo Cockpit (/demo-gym)"
                  : "Enter Worker QR & Desk Kiosk"}
              </Button>
            </Link>
          </div>
        </CardContent>
      </Card>

      <CardTitle className="mt-6 text-center text-[11px] font-normal text-zinc-500">
        Need a new gym tenant?{" "}
        <Link href="/admin/gyms/new" className="text-orange-400 hover:underline">
          Agency Onboarding →
        </Link>
      </CardTitle>
    </main>
  );
}
