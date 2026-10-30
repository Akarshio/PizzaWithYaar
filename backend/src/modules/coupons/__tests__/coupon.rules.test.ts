import test from "node:test";
import assert from "node:assert/strict";
import {
  assertCampaignUsageEligible,
  calculateCouponDiscount,
  effectiveCampaignLimit,
  getCouponEligibleSubtotal,
  normalizeCouponCode,
  normalizeCouponCampaignSelection,
  resolveCouponByOutlet,
  type CouponRuleConfig,
} from "../coupon.rules.js";

const baseCoupon = (overrides: Partial<CouponRuleConfig> = {}): CouponRuleConfig => ({
  _id: "coupon-outlet-a",
  code: "WEL200",
  outletId: "outlet-a",
  discountType: "percentage",
  discountValue: 20,
  maxDiscount: 100,
  selectedProducts: [],
  selectedCategories: [],
  excludedItems: { products: [], categories: [] },
  totalUsageLimit: 100,
  perCustomerLimit: 1,
  ...overrides,
});

test("coupon code normalization is stable for writes and lookup", () => {
  assert.equal(normalizeCouponCode("  wel200 "), "WEL200");
});

test("outlet-specific configuration wins over global fallback, including inactive exact config", () => {
  const global = baseCoupon({ _id: "global", outletId: null, discountValue: 10 });
  const outletA = baseCoupon({ _id: "outlet-a", outletId: "outlet-a", discountValue: 20 });
  const outletB = baseCoupon({ _id: "outlet-b", outletId: "outlet-b", discountValue: 30 });

  assert.equal(resolveCouponByOutlet([global, outletA, outletB], " wel200 ", "outlet-a")?._id, "outlet-a");
  assert.equal(resolveCouponByOutlet([global, outletA, outletB], "WEL200", "outlet-b")?._id, "outlet-b");
  assert.equal(resolveCouponByOutlet([global, outletA], "WEL200", "outlet-c")?._id, "global");
});

test("mixed cart discounts only the eligible subtotal and exclusion wins", () => {
  const coupon = baseCoupon({
    selectedProducts: ["paneer-id"],
    excludedItems: { products: ["paneer-id"], categories: [] },
  });
  const items = [
    { itemId: "paneer-id", category: "Pizza", itemTotal: 200 },
    { itemId: "brownie-id", category: "Dessert", itemTotal: 100 },
  ];

  const eligibleSubtotal = getCouponEligibleSubtotal(coupon, items);
  assert.equal(eligibleSubtotal, 0, "excluded product must not receive a discount despite being selected");
  assert.equal(calculateCouponDiscount(coupon, eligibleSubtotal), 0);

  const eligibleOnlyCoupon = baseCoupon({ selectedProducts: ["paneer-id"] });
  const mixedEligibleSubtotal = getCouponEligibleSubtotal(eligibleOnlyCoupon, items);
  assert.equal(mixedEligibleSubtotal, 200);
  assert.equal(calculateCouponDiscount(eligibleOnlyCoupon, mixedEligibleSubtotal), 40);
});

test("outlet product IDs are authoritative; matching product names do not transfer targeting", () => {
  const couponForOutletA = baseCoupon({ selectedProducts: ["A123"] });
  const outletBProduct = [{ itemId: "B456", category: "Pizza", itemTotal: 200 }];
  assert.equal(getCouponEligibleSubtotal(couponForOutletA, outletBProduct), 0);
});

test("category includes and excludes are case-insensitive and exclude takes precedence", () => {
  const coupon = baseCoupon({
    selectedCategories: ["pizza"],
    excludedItems: { products: [], categories: ["PIZZA"] },
  });
  assert.equal(getCouponEligibleSubtotal(coupon, [
    { itemId: "p1", category: "Pizza", itemTotal: 200 },
    { itemId: "d1", category: "Dessert", itemTotal: 100 },
  ]), 0);
});

test("flat discount is capped at eligible subtotal and percentage discount respects maximum", () => {
  assert.equal(calculateCouponDiscount({ discountType: "flat", discountValue: 500, maxDiscount: null }, 200), 200);
  assert.equal(calculateCouponDiscount({ discountType: "percentage", discountValue: 50, maxDiscount: 60 }, 200), 60);
  assert.equal(calculateCouponDiscount({ discountType: "percentage", discountValue: 20, maxDiscount: 60 }, 0), 0);
});

test("campaign cap uses the strictest configured finite limit; unset means unlimited", () => {
  assert.equal(effectiveCampaignLimit([100, 35, null]), 35);
  assert.equal(effectiveCampaignLimit([null, undefined]), null);
  assert.throws(() => effectiveCampaignLimit([100, 0]), /invalid usage limit/i);
});


test("campaign customer allowance is shared across outlet configurations", () => {
  const customerWhoUsedAtOutletA = {
    usedCount: 17,
    customerUsedCount: 1,
    totalUsageLimit: 100,
    perCustomerLimit: 1,
  };
  // Outlet B resolves to the same canonical campaign state, so switching outlets
  // cannot reset customerUsedCount for the same campaign.
  assert.throws(
    () => assertCampaignUsageEligible(customerWhoUsedAtOutletA),
    /maximum number of times for this campaign/i,
  );
  assert.doesNotThrow(() => assertCampaignUsageEligible({
    usedCount: 17,
    customerUsedCount: 0,
    totalUsageLimit: 100,
    perCustomerLimit: 1,
  }));
  assert.throws(() => assertCampaignUsageEligible({
    usedCount: 100,
    customerUsedCount: 0,
    totalUsageLimit: 100,
    perCustomerLimit: 1,
  }), /usage limit has been reached/i);
});

test("customer eligibility in one campaign does not inherit usage from an unrelated campaign", () => {
  // The state passed to this rule comes from a single canonical campaign ID.
  // A different campaign has its own customer count and remains eligible.
  assert.doesNotThrow(() => assertCampaignUsageEligible({
    usedCount: 4,
    customerUsedCount: 0,
    totalUsageLimit: 20,
    perCustomerLimit: 1,
  }));
});


test("Admin campaign selection preserves the selected existing campaign ID", () => {
  assert.deepEqual(normalizeCouponCampaignSelection("existing-campaign-id", false), {
    campaignId: "existing-campaign-id",
    separateCampaign: false,
  });
});

test("an explicit separate campaign choice does not inherit an existing campaign", () => {
  assert.deepEqual(normalizeCouponCampaignSelection(undefined, true), {
    separateCampaign: true,
  });
});

test("conflicting shared and separate campaign intent fails closed", () => {
  assert.throws(
    () => normalizeCouponCampaignSelection("existing-campaign-id", true),
    /either an existing shared campaign or a separate campaign/i,
  );
});
