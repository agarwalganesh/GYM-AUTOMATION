import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegistrar } from "@/components/PwaRegistrar";

export const metadata: Metadata = {
  title: "VyayamOS — White-Label Gym CRM, Billing & WhatsApp Automation",
  description:
    "Premium athletic mobile-first PWA for Indian Gyms: UPI UTR anti-fraud, Razorpay auto-renewals, WhatsApp 24/7 Lead Bot & 9 PM Daily Hisaab.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "black-translucent",
    title: "VyayamOS",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  themeColor: "#06070a",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark">
      <body className="min-h-screen bg-background font-sans text-foreground antialiased">
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
