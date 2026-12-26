import crypto from "crypto";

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

/**
 * Uses the official Razorpay REST API (`POST https://api.razorpay.com/v1/payment_links`)
 * whenever real RAZORPAY_KEY_ID & RAZORPAY_KEY_SECRET are configured.
 * Falls back cleanly to a sandbox `plink_demo_...` URL for /demo-gym pitching.
 */
export async function createRazorpayPaymentLink(params: {
  amountPaise: number;
  customerName: string;
  customerPhone: string;
  description: string;
  referenceId: string;
  gymId?: string;
  memberId?: string;
  callbackUrl?: string;
}): Promise<{ id: string; shortUrl: string; simulated: boolean }> {
  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  const isMissingOrPlaceholder =
    !keyId ||
    !keySecret ||
    keyId.includes("xxxxx") ||
    keySecret.includes("xxxxx");

  if (isMissingOrPlaceholder) {
    const simulatedId = `plink_demo_${params.referenceId.slice(0, 12)}`;
    return {
      id: simulatedId,
      shortUrl: `https://rzp.io/i/${simulatedId}`,
      simulated: true,
    };
  }

  const authHeader =
    "Basic " + Buffer.from(`${keyId}:${keySecret}`).toString("base64");

  const res = await fetch("https://api.razorpay.com/v1/payment_links", {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      amount: Math.round(params.amountPaise),
      currency: "INR",
      accept_partial: true,
      first_min_partial_amount: Math.min(50_000, Math.round(params.amountPaise)),
      description: params.description.slice(0, 120),
      reference_id: params.memberId ?? params.referenceId,
      customer: {
        name: params.customerName,
        contact: params.customerPhone,
      },
      notify: { sms: false, email: false },
      reminder_enable: false,
      notes: {
        gym_id: params.gymId ?? "",
        member_id: params.memberId ?? "",
        invoice_ref: params.referenceId,
      },
      callback_url: params.callbackUrl,
      callback_method: params.callbackUrl ? "get" : undefined,
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Razorpay API error (${res.status}): ${errText}`);
  }

  const json = (await res.json()) as { id: string; short_url: string };
  return {
    id: json.id,
    shortUrl: json.short_url,
    simulated: false,
  };
}
