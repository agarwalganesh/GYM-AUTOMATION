"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  IndianRupee,
  QrCode,
  MessageCircle,
} from "lucide-react";
import { cn } from "@/components/ui/primitives";

export function MobileNav({ slug }: { slug: string }) {
  const pathname = usePathname();

  const items = [
    {
      href: slug === "iron-pulse-fitness" ? "/" : `/g/${slug}/dashboard`,
      label: "Cockpit",
      icon: LayoutDashboard,
    },
    {
      href: `/g/${slug}/members`,
      label: "Members",
      icon: Users,
    },
    {
      href: `/g/${slug}/payments`,
      label: "Hisab",
      icon: IndianRupee,
    },
    {
      href: `/whatsapp-logs`,
      label: "WA Logs",
      icon: MessageCircle,
    },
    {
      href: `/g/${slug}/checkin`,
      label: "QR Desk",
      icon: QrCode,
    },
  ];

  return (
    <nav className="no-print fixed bottom-0 left-0 right-0 z-40 border-t border-white/10 bg-[#080a0f]/95 backdrop-blur-xl">
      <div className="mx-auto flex max-w-xl items-center justify-around px-2 py-1.5">
        {items.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={cn(
                "flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[11px] font-medium transition",
                active
                  ? "bg-orange-500/15 text-orange-400"
                  : "text-zinc-400 hover:text-white"
              )}
            >
              <Icon className={cn("h-5 w-5", active && "stroke-[2.4]")} />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
