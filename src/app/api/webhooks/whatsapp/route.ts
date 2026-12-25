import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";
import { handleIncomingWhatsAppMessage } from "@/lib/store";
import { verifyWhatsAppSignature } from "@/lib/whatsapp";

// Meta Webhook Verification Challenge
export async function GET(req: NextRequest) {
  const mode = req.nextUrl.searchParams.get("hub.mode");
  const token = req.nextUrl.searchParams.get("hub.verify_token");
  const challenge = req.nextUrl.searchParams.get("hub.challenge");
  const expectedToken =
    process.env.WHATSAPP_VERIFY_TOKEN ?? "vyayam_wa_verify_token";

  if (mode === "subscribe" && token === expectedToken) {
    return new NextResponse(challenge ?? "ok", { status: 200 });
  }
  return NextResponse.json({ error: "Verification failed" }, { status: 403 });
}

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-hub-signature-256");

  if (
    !verifyWhatsAppSignature({
      rawBody,
      signatureHeader: signature,
      appSecret: process.env.WHATSAPP_APP_SECRET,
    })
  ) {
    return NextResponse.json({ error: "Invalid WhatsApp signature" }, { status: 401 });
  }

  try {
    const body = JSON.parse(rawBody) as {
      gymSlug?: string;
      from?: string;
      name?: string;
      text?: string;
      entry?: Array<{
        changes?: Array<{
          value?: {
            contacts?: Array<{ profile?: { name?: string }; wa_id?: string }>;
            messages?: Array<{
              id: string;
              from: string;
              text?: { body?: string };
            }>;
          };
        }>;
      }>;
    };

    const appBaseUrl =
      process.env.NEXT_PUBLIC_APP_URL ?? req.nextUrl.origin;

    // Support both official Meta Cloud API payload and simplified test payload
    const metaMsg = body.entry?.[0]?.changes?.[0]?.value?.messages?.[0];
    const metaContact = body.entry?.[0]?.changes?.[0]?.value?.contacts?.[0];

    const fromRaw = metaMsg?.from ?? body.from ?? "";
    const fromPhone = fromRaw.startsWith("+") ? fromRaw : `+${fromRaw}`;
    const text = metaMsg?.text?.body ?? body.text ?? "";
    const senderName = metaContact?.profile?.name ?? body.name;
    const metaMessageId = metaMsg?.id ?? crypto.randomUUID();

    if (!fromRaw || !text) {
      return NextResponse.json({ ok: true, ignored: true });
    }

    const result = await handleIncomingWhatsAppMessage({
      gymSlug: body.gymSlug ?? req.nextUrl.searchParams.get("slug") ?? undefined,
      fromPhone,
      senderName,
      text,
      metaMessageId,
      appBaseUrl,
    });

    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "WhatsApp webhook error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
