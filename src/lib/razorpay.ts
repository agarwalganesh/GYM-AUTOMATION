import crypto from "crypto";
import Razorpay from "razorpay";

export function verifyRazorpaySignature(params: {
  rawBody: string;
  signature: string;
  secret: string;
}): boolean {
  if (!params.signature || !params.secret) return false;
  const expected = crypto
    .createHmac("sha256", params.secret)
    .update(params.rawBody)
    .digest("hex");

  const expectedBuf = Buffer.from(expected, "utf8");
  const sigBuf = Buffer.from(params.signature, "utf8");
  if (expectedBuf.length !== sigBuf.length) return false;
  return crypto.timingSafeEqual(expectedBuf, sigBuf);
}

export async function createRazorpayPaymentLink(params: {
  amountPaise: number;
  customerName: string;
  customerPhone: string;
  description: string;
  referenceId: string;
  callbackUrl?: string;
}): Promise<{ id: string; shortUrl: string; simulated: boolean }> {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (!keyId || !keySecret || keyId.includes("xxxxx")) {
    // Clean sandbox/demo fallback when Razorpay keys are not yet configured
    const simulatedId = `plink_demo_${params.referenceId.slice(0, 12)}`;
    return {
      id: simulatedId,
      shortUrl: `https://rzp.io/i/${simulatedId}`,
      simulated: true,
    };
  }

  const client = new Razorpay({ key_id: keyId, key_secret: keySecret });
  const link = await client.paymentLink.create({
    amount: params.amountPaise,
    currency: "INR",
    accept_partial: true,
    first_min_partial_amount: Math.min(50000, params.amountPaise),
    description: params.description.slice(0, 120),
    reference_id: params.referenceId,
    customer: {
      name: params.customerName,
      contact: params.customerPhone,
    },
    notify: { sms: false, email: false },
    reminder_enable: false,
    callback_url: params.callbackUrl,
    callback_method: params.callbackUrl ? "get" : undefined,
  });

  return {
    id: link.id,
    shortUrl: link.short_url,
    simulated: false,
  };
}
