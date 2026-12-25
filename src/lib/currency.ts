import type { GstMode } from "@/types/domain";

/**
 * Format integer paise as Indian Rupee currency string (e.g., 12450000 -> "₹1,24,500").
 */
export function formatINR(paise: number, showDecimals = false): string {
  const safePaise = Math.round(paise);
  const rupees = safePaise / 100;
  return new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: showDecimals ? 2 : safePaise % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees);
}

/**
 * Convert rupees (string or number) cleanly to integer paise.
 */
export function toPaise(rupees: number | string): number {
  const num = typeof rupees === "string" ? Number.parseFloat(rupees) : rupees;
  if (!Number.isFinite(num) || num < 0) {
    throw new Error("Invalid rupee amount");
  }
  return Math.round(num * 100);
}

export interface BillingBreakdown {
  baseFeePaise: number;
  joiningFeePaise: number;
  taxableSubtotalPaise: number;
  gstAmountPaise: number;
  totalAmountPaise: number;
}

/**
 * Integer-only GST & Joining Fee calculation.
 * - NONE: total = planFee + joiningFee
 * - EXCLUSIVE: gst = round((planFee + joiningFee) * gstPercent / 100)
 * - INCLUSIVE: total = planFee + joiningFee; gst = total - round(total * 100 / (100 + gstPercent))
 */
export function calculatePlanBilling(params: {
  planFeePaise: number;
  joiningFeePaise?: number;
  gstMode: GstMode;
  gstPercent?: number;
}): BillingBreakdown {
  const baseFeePaise = Math.max(0, Math.round(params.planFeePaise));
  const joiningFeePaise = Math.max(0, Math.round(params.joiningFeePaise ?? 0));
  const gross = baseFeePaise + joiningFeePaise;
  const rate = params.gstPercent ?? 18;

  if (params.gstMode === "NONE" || rate <= 0) {
    return {
      baseFeePaise,
      joiningFeePaise,
      taxableSubtotalPaise: gross,
      gstAmountPaise: 0,
      totalAmountPaise: gross,
    };
  }

  if (params.gstMode === "EXCLUSIVE") {
    const gstAmountPaise = Math.round((gross * rate) / 100);
    return {
      baseFeePaise,
      joiningFeePaise,
      taxableSubtotalPaise: gross,
      gstAmountPaise,
      totalAmountPaise: gross + gstAmountPaise,
    };
  }

  // INCLUSIVE
  const taxableSubtotalPaise = Math.round((gross * 100) / (100 + rate));
  const gstAmountPaise = gross - taxableSubtotalPaise;
  return {
    baseFeePaise,
    joiningFeePaise,
    taxableSubtotalPaise,
    gstAmountPaise,
    totalAmountPaise: gross,
  };
}
