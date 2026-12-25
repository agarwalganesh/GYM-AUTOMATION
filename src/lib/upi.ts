/**
 * UPI QR Deep-Link & Anti-Fraud 12-Digit UTR Validation
 */

export const UTR_REGEX = /^[0-9]{12}$/;

export function validateUTR(utr: string): boolean {
  return UTR_REGEX.test(utr.trim());
}

export function buildUpiDeepLink(params: {
  upiId: string;
  payeeName: string;
  amountPaise: number;
  transactionNote: string;
}): string {
  const rupees = (params.amountPaise / 100).toFixed(2);
  const query = new URLSearchParams({
    pa: params.upiId,
    pn: params.payeeName,
    am: rupees,
    cu: "INR",
    tn: params.transactionNote.slice(0, 50),
  });
  return `upi://pay?${query.toString()}`;
}
