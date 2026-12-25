"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import QRCode from "qrcode";
import {
  AlertTriangle,
  CheckCircle2,
  CloudOff,
  QrCode,
  RefreshCw,
  Wifi,
} from "lucide-react";
import type { AttendanceLog, Gym, Member } from "@/types/domain";
import {
  enqueueOfflineCheckIn,
  flushOfflineCheckIns,
  getQueuedCheckIns,
} from "@/lib/offline-queue";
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

export default function QrCheckInPage() {
  const { slug } = useParams<{ slug: string }>();
  const [gym, setGym] = useState<Gym | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [phoneOrPin, setPhoneOrPin] = useState("");
  const [isOnline, setIsOnline] = useState(true);
  const [queuedCount, setQueuedCount] = useState(0);
  const [result, setResult] = useState<{
    member?: Member;
    alertFlag: AttendanceLog["alertFlag"] | "OFFLINE_QUEUED";
    alertMessage: string;
  } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const syncOfflineQueue = useCallback(async () => {
    const res = await flushOfflineCheckIns();
    setQueuedCount(res.remaining);
  }, []);

  useEffect(() => {
    setIsOnline(navigator.onLine);
    getQueuedCheckIns()
      .then((list) => setQueuedCount(list.length))
      .catch(() => {});

    const onOnline = () => {
      setIsOnline(true);
      syncOfflineQueue();
    };
    const onOffline = () => setIsOnline(false);

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, [syncOfflineQueue]);

  useEffect(() => {
    fetch(`/api/gyms/${slug}/checkin`)
      .then((r) => r.json())
      .then((d: { gym?: Gym }) => {
        if (d.gym) setGym(d.gym);
      })
      .catch(() => {});

    const checkinUrl =
      typeof window !== "undefined"
        ? `${window.location.origin}/g/${slug}/checkin`
        : `/g/${slug}/checkin`;
    QRCode.toDataURL(checkinUrl, { width: 180, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [slug]);

  async function handleCheckIn(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    const clientEventId = crypto.randomUUID();

    if (!navigator.onLine) {
      const next = await enqueueOfflineCheckIn({
        slug,
        phoneOrPin,
        clientEventId,
        queuedAt: new Date().toISOString(),
      });
      setQueuedCount(next.length);
      setResult({
        alertFlag: "OFFLINE_QUEUED",
        alertMessage:
          "Basement offline mode: Check-in cached in IndexedDB & will sync idempotently when online.",
      });
      setPhoneOrPin("");
      return;
    }

    try {
      const res = await fetch(`/api/gyms/${slug}/checkin`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneOrPin,
          clientEventId,
          source: "QR_KIOSK",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Check-in failed");
        return;
      }
      setResult({
        member: data.member,
        alertFlag: data.alertFlag,
        alertMessage: data.alertMessage,
      });
      setPhoneOrPin("");
    } catch {
      const next = await enqueueOfflineCheckIn({
        slug,
        phoneOrPin,
        clientEventId,
        queuedAt: new Date().toISOString(),
      });
      setQueuedCount(next.length);
      setResult({
        alertFlag: "OFFLINE_QUEUED",
        alertMessage:
          "Network unreachable: Check-in cached in IndexedDB with idempotent client_event_id.",
      });
      setPhoneOrPin("");
    }
  }

  return (
    <div className="min-h-screen pb-24">
      <header className="sticky top-0 z-30 border-b border-border bg-background/95 backdrop-blur">
        <div className="mx-auto flex max-w-xl items-center justify-between px-4 py-3">
          <div>
            <h1 className="text-base font-bold">QR Attendance Kiosk</h1>
            <p className="text-xs text-muted-foreground">
              {gym?.name ?? slug} • IndexedDB Offline-Ready
            </p>
          </div>
          <Badge variant={isOnline ? "success" : "warning"}>
            {isOnline ? (
              <span className="flex items-center gap-1">
                <Wifi className="h-3 w-3" /> ONLINE
              </span>
            ) : (
              <span className="flex items-center gap-1">
                <CloudOff className="h-3 w-3" /> OFFLINE
              </span>
            )}
          </Badge>
        </div>
      </header>

      <main className="mx-auto max-w-xl space-y-4 px-4 py-4">
        {queuedCount > 0 && (
          <div className="flex items-center justify-between rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200">
            <span>{queuedCount} offline check-in(s) in IndexedDB queue</span>
            <Button size="sm" variant="outline" onClick={syncOfflineQueue}>
              <RefreshCw className="h-3.5 w-3.5" /> Sync Now
            </Button>
          </div>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-sm">
              <QrCode className="h-4 w-4 text-primary" /> Member Self Check-In
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {qrDataUrl && (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-border bg-background p-4">
                <img
                  src={qrDataUrl}
                  alt="Gym Check-In QR"
                  className="h-36 w-36 rounded-lg bg-white p-1.5"
                />
                <span className="text-[11px] text-muted-foreground">
                  Print &amp; stick at gym entrance: <code>/g/{slug}/checkin</code>
                </span>
              </div>
            )}

            <form onSubmit={handleCheckIn} className="space-y-3">
              <div>
                <Label>Enter Mobile Number or 4-Digit Check-In PIN</Label>
                <Input
                  required
                  placeholder="Try demo PIN: 1001 (Baaki) or 1007 (Expired) or 1002"
                  value={phoneOrPin}
                  onChange={(e) => setPhoneOrPin(e.target.value)}
                />
              </div>
              <Button type="submit" size="lg" className="w-full">
                Check In Now
              </Button>
            </form>

            {error && (
              <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-300">
                {error}
              </div>
            )}

            {result && (
              <div
                className={`flex items-start gap-2.5 rounded-xl border p-3.5 text-xs ${
                  result.alertFlag === "EXPIRED" ||
                  result.alertFlag === "OVERDUE_BAAKI" ||
                  result.alertFlag === "FROZEN"
                    ? "border-red-500/50 bg-red-500/15 text-red-200"
                    : result.alertFlag === "EXPIRING_SOON" ||
                        result.alertFlag === "OFFLINE_QUEUED"
                      ? "border-amber-500/50 bg-amber-500/15 text-amber-200"
                      : "border-emerald-500/50 bg-emerald-500/15 text-emerald-200"
                }`}
              >
                {result.alertFlag === "NONE" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <div className="space-y-1">
                  {result.member && (
                    <div className="font-bold">
                      {result.member.fullName} ({result.member.status})
                    </div>
                  )}
                  <div>{result.alertMessage}</div>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </main>

      <MobileNav slug={slug} />
    </div>
  );
}
