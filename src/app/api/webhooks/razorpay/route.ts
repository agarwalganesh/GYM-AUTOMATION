import { NextRequest, NextResponse } from "next/server";
import { verifyRazorpaySignature } from "@/lib/razorpay";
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
      return NextResponse.json({ error: "Invalid Razorpay signature" }, { status: 401 });
    }
  }

  try {
    const payload = JSON.parse(rawBody) as {
      event?: string;
      payload?: {
        payment?: {
          entity?: {
            id: string;
            amount: number;
            notes?: { payment_link_id?: string };
          };
        };
        payment_link?: {
          entity?: {
            id: string;
            amount_paid: number;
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
    const amountPaise =
      paymentEntity?.amount ?? linkEntity?.amount_paid ?? 0;

    const eventId = req.headers.get("x-razorpay-event-id") ?? `${payload.event}:${paymentId}`;

    const result = processRazorpayWebhookEvent({
      eventId,
      paymentLinkId,
      razorpayPaymentId: paymentId,
      amountPaise,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Webhook processing failed";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
