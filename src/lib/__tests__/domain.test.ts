import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { calculatePlanBilling, formatINR } from "../currency";
import {
  addCalendarMonths,
  computeRenewalWindow,
  computeUnfreezeEndDate,
} from "../dates";
import { resolveUniqueSlug } from "../slugs";
import { validateUTR } from "../upi";
import {
  enrollMember,
  generateMemberPaymentLink,
  getGymMembers,
  getGymPlans,
  processRazorpayWebhookEvent,
  provisionGym,
  recordQrCheckIn,
  resetDemoData,
  toggleMemberFreeze,
  voidOrRefundPayment,
} from "../store";

describe("VyayamOS Critical Edge Cases", () => {
  it("handles month-end overflow cleanly (Jan 31 + 1 month = Feb 28/29)", () => {
    assert.equal(addCalendarMonths("2026-01-31", 1), "2026-02-28");
    assert.equal(addCalendarMonths("2024-01-31", 1), "2024-02-29");
  });

  it("stacks early renewal from old_end_date + 1 day and late renewal from today", () => {
    const early = computeRenewalWindow({
      currentEndDate: "2026-06-20",
      todayLocal: "2026-06-15",
      durationMonths: 1,
    });
    assert.equal(early.startDate, "2026-06-21");

    const late = computeRenewalWindow({
      currentEndDate: "2026-06-05",
      todayLocal: "2026-06-15",
      durationMonths: 1,
      backdate: false,
    });
    assert.equal(late.startDate, "2026-06-15");

    const backdated = computeRenewalWindow({
      currentEndDate: "2026-06-05",
      todayLocal: "2026-06-15",
      durationMonths: 1,
      backdate: true,
    });
    assert.equal(backdated.startDate, "2026-06-06");
  });

  it("shifts plan_end_date forward by N freeze days on unfreeze", () => {
    assert.equal(computeUnfreezeEndDate("2026-07-01", 14), "2026-07-15");
  });

  it("calculates GST inclusive & exclusive in integer paise without float errors", () => {
    const excl = calculatePlanBilling({
      planFeePaise: 100_000,
      joiningFeePaise: 50_000,
      gstMode: "EXCLUSIVE",
      gstPercent: 18,
    });
    assert.equal(excl.gstAmountPaise, 27_000);
    assert.equal(excl.totalAmountPaise, 177_000);

    const incl = calculatePlanBilling({
      planFeePaise: 118_000,
      joiningFeePaise: 0,
      gstMode: "INCLUSIVE",
      gstPercent: 18,
    });
    assert.equal(incl.taxableSubtotalPaise, 100_000);
    assert.equal(incl.gstAmountPaise, 18_000);
    assert.equal(incl.totalAmountPaise, 118_000);
    assert.equal(formatINR(12450000), "₹1,24,500");
  });

  it("blocks reserved slugs and disambiguates city collisions", () => {
    assert.throws(
      () =>
        resolveUniqueSlug({
          desiredSlug: "admin",
          city: "Bhopal",
          existingSlugs: new Set(),
        }),
      /reserved/
    );

    const resolved = resolveUniqueSlug({
      desiredSlug: "iron-temple",
      city: "Bhopal",
      existingSlugs: new Set(["iron-temple"]),
    });
    assert.equal(resolved, "iron-temple-bhopal");
  });

  it("enforces strict 12-digit UTR format & uniqueness across enrollments", () => {
    assert.equal(validateUTR("412345678901"), true);
    assert.equal(validateUTR("12345"), false);
    assert.equal(validateUTR("41234567890A"), false);

    const { gym, plans } = provisionGym({
      name: "Test Barbell Club",
      desiredSlug: "test-barbell",
      city: "Pune",
      fullAddress: "Kothrud, Pune",
      ownerName: "Amitabh",
      ownerPhone: "+919820000111",
      isDemoMode: false,
    });

    const enrolled = enrollMember({
      gymId: gym.id,
      fullName: "Member One",
      phone: "+919820000222",
      planId: plans[0].id,
      paidNowPaise: 100_000,
      paymentMethod: "UPI_MANUAL",
      utrNumber: "998877665544",
    });
    assert.equal(enrolled.payment?.utrNumber, "998877665544");

    assert.throws(
      () =>
        enrollMember({
          gymId: gym.id,
          fullName: "Member Two",
          phone: "+919820000333",
          planId: plans[0].id,
          paidNowPaise: 100_000,
          paymentMethod: "UPI_MANUAL",
          utrNumber: "998877665544",
        }),
      /Duplicate UTR/
    );
  });

  it("guarantees webhook idempotency, offline check-in idempotency, freeze shift, void audit, and demo reset", async () => {
    const { gym } = provisionGym({
      name: "Demo Pitch Gym",
      desiredSlug: "demo-pitch-gym",
      city: "Jaipur",
      fullAddress: "MI Road, Jaipur",
      ownerName: "Dev",
      ownerPhone: "+919829000111",
      isDemoMode: true,
    });

    assert.ok(getGymMembers(gym.id).length >= 10);

    // Cleanly wipe demo data while preserving plans
    const wipe = resetDemoData(gym.id);
    assert.equal(wipe.ok, true);
    assert.equal(getGymMembers(gym.id).length, 0);
    assert.equal(getGymPlans(gym.id).length, 4);

    // Enroll + Razorpay idempotency
    const plan = getGymPlans(gym.id)[0];
    const { member, payment } = enrollMember({
      gymId: gym.id,
      fullName: "Suresh Raina",
      phone: "+919829000222",
      planId: plan.id,
      paidNowPaise: 50_000,
      paymentMethod: "CASH",
    });

    // Staff void requires mandatory reason
    assert.throws(
      () =>
        voidOrRefundPayment({
          gymId: gym.id,
          paymentId: payment!.id,
          actorRole: "GYM_STAFF",
          newStatus: "VOIDED",
          reason: "bad",
        }),
      /Mandatory reason/
    );
    const voided = voidOrRefundPayment({
      gymId: gym.id,
      paymentId: payment!.id,
      actorRole: "GYM_STAFF",
      newStatus: "VOIDED",
      reason: "Entered wrong cash amount",
    });
    assert.equal(voided.status, "VOIDED");

    // Razorpay payment link + duplicate webhook retry test
    const link = await generateMemberPaymentLink({
      gymId: gym.id,
      memberId: member.id,
    });
    const first = processRazorpayWebhookEvent({
      eventId: "evt_unique_1",
      paymentLinkId: link.invoice.razorpayPaymentLinkId!,
      razorpayPaymentId: "pay_rzp_1",
      amountPaise: link.invoice.stillDuePaise,
    });
    assert.equal(first.duplicate, false);

    const retry = processRazorpayWebhookEvent({
      eventId: "evt_unique_1",
      paymentLinkId: link.invoice.razorpayPaymentLinkId!,
      razorpayPaymentId: "pay_rzp_1",
      amountPaise: link.invoice.stillDuePaise,
    });
    assert.equal(retry.duplicate, true);

    // Offline check-in idempotency
    const evtId = "550e8400-e29b-41d4-a716-446655440000";
    const c1 = recordQrCheckIn({
      slug: gym.slug,
      phoneOrPin: member.phone,
      clientEventId: evtId,
      source: "OFFLINE_SYNC",
    });
    const c2 = recordQrCheckIn({
      slug: gym.slug,
      phoneOrPin: member.phone,
      clientEventId: evtId,
      source: "OFFLINE_SYNC",
    });
    assert.equal(c1.duplicate, false);
    assert.equal(c2.duplicate, true);

    // Freeze / Unfreeze shifts planEndDate forward
    const oldEnd = member.planEndDate!;
    toggleMemberFreeze({
      gymId: gym.id,
      memberId: member.id,
      action: "FREEZE",
      freezeDays: 10,
    });
    const unfrozen = toggleMemberFreeze({
      gymId: gym.id,
      memberId: member.id,
      action: "UNFREEZE",
    });
    assert.equal(unfrozen.planEndDate, computeUnfreezeEndDate(oldEnd, 10));
  });
});
