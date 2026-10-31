import test from "node:test";
import assert from "node:assert/strict";
import {
  calculatePhoneNumberOfferDiscount,
  getPhoneNumberDiscountPercent,
  getPhoneNumberOfferEligibleSubtotal,
  getPhoneNumberOfferEligibleSubtotalAfterCoverageValidation,
  isPhoneNumberOfferEligibleSubtotalWithinLimits,
  isPhoneNumberOfferScheduledNow,
  comparePhoneNumberOfferCandidates,
  normalizePhoneDigits,
} from "../phone-number-offer.rules.js";

test("direct mode uses the last two digits without whole-number conversion", () => {
  assert.equal(getPhoneNumberDiscountPercent("+91 98765 43247", "direct"), 47);
  assert.equal(getPhoneNumberDiscountPercent("9876543212", "direct"), 12);
  assert.equal(getPhoneNumberDiscountPercent("9876543299", "direct"), 99);
  assert.equal(getPhoneNumberDiscountPercent("9876543200", "direct"), 0);
});

test("divisor mode preserves fractional percentage precision", () => {
  assert.equal(getPhoneNumberDiscountPercent("9876543247", "divisor", 2), 23.5);
  assert.equal(getPhoneNumberDiscountPercent("9876543247", "divisor", 3), 47 / 3);
  assert.equal(getPhoneNumberDiscountPercent("9876543247", "divisor", 4), 11.75);
  assert.equal(getPhoneNumberDiscountPercent("9876543247", "divisor", 5), 9.4);
  assert.throws(() => getPhoneNumberDiscountPercent("9876543247", "divisor", 0));
  assert.throws(() => getPhoneNumberDiscountPercent("9876543247", "divisor", -2));
  assert.throws(() => getPhoneNumberDiscountPercent("9876543247", "divisor", 1.5));
});

test("discount uses eligible subtotal and rounds currency only", () => {
  assert.equal(calculatePhoneNumberOfferDiscount(400, 47), 188);
  assert.equal(calculatePhoneNumberOfferDiscount(400, 47 / 3), 62.67);
  assert.equal(calculatePhoneNumberOfferDiscount(0, 47), 0);
});

test("eligible subtotal thresholds use only the eligible pre-discount subtotal", () => {
  // The mixed cart is ₹600 overall, but only ₹400 is in the offer target.
  const eligibleSubtotal = getPhoneNumberOfferEligibleSubtotal({
    scope: "specific_outlet", selectedProducts: ["pizza-a", "pizza-b"],
  }, [
    { itemId: "pizza-a", category: "pizza", itemTotal: 200 },
    { itemId: "pizza-b", category: "pizza", itemTotal: 200 },
    { itemId: "cake", category: "dessert", itemTotal: 100 },
    { itemId: "drink", category: "beverage", itemTotal: 100 },
  ]);
  assert.equal(eligibleSubtotal, 400);
  assert.equal(isPhoneNumberOfferEligibleSubtotalWithinLimits(99, 100, 500), false);
  assert.equal(isPhoneNumberOfferEligibleSubtotalWithinLimits(100, 100, 500), true);
  assert.equal(isPhoneNumberOfferEligibleSubtotalWithinLimits(400, 100, 500), true);
  assert.equal(isPhoneNumberOfferEligibleSubtotalWithinLimits(500, 100, 500), true);
  assert.equal(isPhoneNumberOfferEligibleSubtotalWithinLimits(501, 100, 500), false);
  assert.equal(isPhoneNumberOfferEligibleSubtotalWithinLimits(600, 100, 500), false);
  assert.equal(isPhoneNumberOfferEligibleSubtotalWithinLimits(0, 0, null), false);
});

test("best offer comparator uses discount amount then stable creation/id tie-breakers", () => {
  const base = { discountAmount: 50, createdAt: "2026-10-01T00:00:00.000Z" };
  assert.ok(comparePhoneNumberOfferCandidates(
    { ...base, id: "older", createdAt: "2026-09-30T00:00:00.000Z" },
    { ...base, id: "newer", createdAt: "2026-10-01T00:00:00.000Z" },
  ) < 0);
  assert.ok(comparePhoneNumberOfferCandidates(
    { ...base, id: "a" },
    { ...base, id: "b" },
  ) < 0);
  assert.ok(comparePhoneNumberOfferCandidates(
    { ...base, id: "small", discountAmount: 20 },
    { ...base, id: "large", discountAmount: 70 },
  ) > 0);
});

test("specific outlet targeting uses IDs and exclusions win", () => {
  const subtotal = getPhoneNumberOfferEligibleSubtotal({
    scope: "specific_outlet", selectedProducts: ["a"], excludedProducts: ["b"],
    selectedCategories: ["pizza"], excludedCategories: ["drink"],
  }, [
    { itemId: "a", category: "other", itemTotal: 100 },
    { itemId: "b", category: "pizza", itemTotal: 200 },
    { itemId: "c", category: "pizza", itemTotal: 300 },
    { itemId: "d", category: "drink", itemTotal: 50 },
  ]);
  assert.equal(subtotal, 400);
});

test("all outlets targeting uses stable global keys", () => {
  const subtotal = getPhoneNumberOfferEligibleSubtotal({
    scope: "all_outlets", selectedProductKeys: ["paneer_pizza"], excludedProductKeys: ["cola"],
  }, [
    { itemId: "outlet-a-1", productKey: "paneer_pizza", category: "pizza", itemTotal: 200 },
    { itemId: "outlet-b-2", productKey: "cola", category: "drink", itemTotal: 80 },
    { itemId: "outlet-b-3", productKey: "veg_pizza", category: "pizza", itemTotal: 150 },
  ]);
  assert.equal(subtotal, 200);
});

test("All Outlets validates configured key coverage without rejecting an unrelated unmapped mixed-cart line", async () => {
  const offer = {
    scope: "all_outlets" as const,
    selectedProductKeys: ["paneer_pizza"],
    selectedCategories: ["dessert"],
  };
  const items = [
    { itemId: "mapped-paneer", productKey: "paneer_pizza", category: "pizza", itemTotal: 200 },
    { itemId: "unmapped-side", productKey: null, category: "sides", itemTotal: 100 },
    { itemId: "unmapped-dessert", productKey: null, category: "dessert", itemTotal: 50 },
  ];
  let coverageValidationCalls = 0;
  const eligibleSubtotal = await getPhoneNumberOfferEligibleSubtotalAfterCoverageValidation(
    offer,
    items,
    async () => { coverageValidationCalls += 1; },
  );
  assert.equal(coverageValidationCalls, 1, "configured global product keys must still be coverage-validated");
  assert.equal(eligibleSubtotal, 250, "the unrelated unmapped line must not invalidate the offer, while category-matched unmapped items remain eligible");
});

test("schedule uses India local date, weekday and inclusive time boundaries", () => {
  const offer = { startDate: "2026-10-31", endDate: "2026-10-31", weekdays: ["saturday" as const], dailyStartTime: "12:00", dailyEndTime: "16:00" };
  assert.equal(isPhoneNumberOfferScheduledNow(offer, new Date("2026-10-31T06:30:00.000Z")), true);
  assert.equal(isPhoneNumberOfferScheduledNow(offer, new Date("2026-10-31T10:31:00.000Z")), false);
});

test("phone normalization rejects malformed values", () => {
  assert.equal(normalizePhoneDigits("+91 98765 43247"), "9876543247");
  assert.throws(() => normalizePhoneDigits("12345"));
});
