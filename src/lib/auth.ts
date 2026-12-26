import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { AppRole } from "@/types/domain";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { createSupabaseAdminClient } from "@/lib/supabase/server";

export interface SessionContext {
  authenticated: boolean;
  mode: "SUPABASE" | "DEMO";
  userId: string | null;
  email: string | null;
  gymId: string | null;
  role: AppRole;
}

/**
 * Resolves logged-in user's gym_id & role from Supabase Auth + gym_users.
 * Gracefully falls back to DEMO owner context when Supabase env vars are absent.
 */
export async function resolveSessionContext(): Promise<SessionContext> {
  if (!isSupabaseConfigured()) {
    return {
      authenticated: true,
      mode: "DEMO",
      userId: "demo-owner",
      email: "ganesh@ironpulse.in",
      gymId: "11111111-1111-4111-8111-111111111111",
      role: "GYM_OWNER",
    };
  }

  const cookieStore = await cookies();
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(
          cookiesToSet: Array<{
            name: string;
            value: string;
            options?: Record<string, unknown>;
          }>
        ) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => {
              cookieStore.set(name, value, options);
            });
          } catch {
            // Read-only cookie context in Server Components
          }
        },
      },
    }
  );

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return {
      authenticated: false,
      mode: "SUPABASE",
      userId: null,
      email: null,
      gymId: null,
      role: "GYM_STAFF",
    };
  }

  const admin = createSupabaseAdminClient();
  const lookupClient = admin ?? supabase;

  const { data: mapping } = await lookupClient
    .from("gym_users")
    .select("gym_id, role")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .limit(1)
    .maybeSingle();

  return {
    authenticated: true,
    mode: "SUPABASE",
    userId: user.id,
    email: user.email ?? null,
    gymId: (mapping?.gym_id as string | null) ?? null,
    role: ((mapping?.role as AppRole | undefined) ?? "GYM_STAFF"),
  };
}
