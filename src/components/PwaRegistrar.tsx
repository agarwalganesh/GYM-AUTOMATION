"use client";

import { useEffect } from "react";
import { flushOfflineCheckIns } from "@/lib/offline-queue";

export function PwaRegistrar() {
  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }

    const onOnline = () => {
      flushOfflineCheckIns().catch(() => {});
    };

    window.addEventListener("online", onOnline);
    if (navigator.onLine) {
      flushOfflineCheckIns().catch(() => {});
    }
    return () => window.removeEventListener("online", onOnline);
  }, []);

  return null;
}
