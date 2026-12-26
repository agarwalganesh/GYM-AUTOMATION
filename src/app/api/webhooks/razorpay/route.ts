import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { verifyRazorpaySignature } from "@/lib/razorpay";
import { formatINR } from "@/lib/currency";
import { dispatchWhatsAppMessage } from "@/lib/whatsapp";
import {
  isPersistentStoreEnabled,
  logWhatsAppMessageInSupabase,
  processRazorpayWebhookInSupabase,
} from "@/lib/supabaseStore";
import { processRazorpayWebhookEvent } from "@/lib/store";

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-razorpay-signature") ?? "";
  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;

  if (webhookSecret && !webhookSecret.includes("xxxx")) {
    const valid = verifyRazorpaySignature({
      rawBody,
      signature,
      secret: webhookSecret,
    });
    if (!valid) {
      return NextResponse.json(
        { error: "Invalid Razorpay signature" },
        { status: 401 }
      );
    }
  }

  try {
    const payload = JSON.parse(rawBody) as {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id: string;
            order_id?: string;
            amount: number;
            notes?: {
              payment_link_id?: string;
              gym_id?: string;
              member_id?: string;
            };
          };
        };
        payment_link?: {
          entity?: {
            id: string;
            amount_paid: number;
            notes?: {
              gym_id?: string;
              member_id?: string;
            };
          };
        };
      };
    };

    if (
      payload.event !== "payment.captured" &&
      payload.event !== "payment_link.paid"
    ) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const paymentEntity = payload.payload?.payment?.entity;
    const linkEntity = payload.payload?.payment_link?.entity;
    const paymentId = paymentEntity?.id ?? `pay_${Date.now()}`;
    const paymentLinkId =
      linkEntity?.id ?? paymentEntity?.notes?.payment_link_id ?? "";
    const amountPaise = paymentEntity?.amount ?? linkEntity?.amount_paid ?? 0;
    const eventId =
      req.headers.get("x-razorpay-event-id") ??
      `${payload.event}:${paymentId}`;

    if (isPersistentStoreEnabled()) {
      const payloadHash = crypto
        .createHash("sha256")
        .update(rawBody)
        .digest("hex");

      const result = await processRazorpayWebhookInSupabase({
        eventId,
        payloadHash,
        paymentId,
        orderId: paymentEntity?.order_id ?? null,
        paymentLinkId,
        amountPaise,
        gymId:
          paymentEntity?.notes?.gym_id ?? linkEntity?.notes?.gym_id ?? null,
        memberId:
          paymentEntity?.notes?.member_id ??
          linkEntity?.notes?.member_id ??
          null,
      });

      if (result.ok && !result.duplicate && result.memberPhone && result.gymId) {
        const receiptMsg = `✅ *Payment Received!*\n\nNamaste ${result.memberName ?? "Member"}, we received *${formatINR(amountPaise)}* via Razorpay.\nReceipt: *${result.receiptNumber}*\nValid till: *${result.newEndDate ?? "Updated"}*\n\nThank you for training with us! 💪`;
        const wa = await dispatchWhatsAppMessage({
          toPhone: result.memberPhone,
          body: receiptMsg,
          useTemplate: false,
          gymCredits: 1000,
        });
        await logWhatsAppMessageInSupabase({
          gymId: result.gymId,
          phone: result.memberPhone,
          direction: "OUTBOUND",
          messageType: "TEXT",
          body: receiptMsg,
          metaMessageId: wa.metaMessageId,
          deliveryStatus: wa.status,
          reminderStage: "PAYMENT_RECEIPT",
        });
      }

      return NextResponse.json({ source: "supabase", ...result });
    }

    const result = processRazorpayWebhookEvent({
      eventId,
      paymentLinkId,
      razorpayPaymentId: paymentId,
      amountPaise,
    });

    return NextResponse.json({ source: "demo_store", ...result });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Webhook processing failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
