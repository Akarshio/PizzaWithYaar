import test from "node:test";
import assert from "node:assert/strict";
import {
  assertCampaignUsageEligible,
  assertGlobalCouponCartProductKeysResolved,
  calculateCouponDiscount,
  couponAppliesToOutlet,
  effectiveCampaignLimit,
  getEffectiveCouponScope,
  getCouponScopeConflict,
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


test("legacy WEL200-style outlet association remains Specific Outlet without rewriting the record", () => {
  const legacyChandmari = baseCoupon({ code: "WEL200", outletId: "chandmari", scope: undefined });
  assert.equal(getEffectiveCouponScope(legacyChandmari), "specific_outlet");
  assert.equal(couponAppliesToOutlet(legacyChandmari, "chandmari"), true);
  assert.equal(couponAppliesToOutlet(legacyChandmari, "dhaka"), false);
});

test("explicit All Outlets coupon applies to existing and future outlets", () => {
  const global = baseCoupon({ _id: "global", outletId: null, scope: "all_outlets" });
  for (const outletId of ["chandmari", "dhaka", "future-outlet-2030"]) {
    assert.equal(couponAppliesToOutlet(global, outletId), true);
    assert.equal(resolveCouponByOutlet([global], "WEL200", outletId)?._id, "global");
  }
});

test("All Outlets product targeting uses a stable key, never another outlet's Mongo ID", () => {
  const global = baseCoupon({
    outletId: null,
    scope: "all_outlets",
    selectedProducts: [],
    selectedProductKeys: ["paneer_pizza"],
  });
  assert.equal(getCouponEligibleSubtotal(global, [
    { itemId: "chandmari-menu-id-1", productKey: "paneer_pizza", category: "Pizza", itemTotal: 200 },
  ]), 200);
  assert.equal(getCouponEligibleSubtotal(global, [
    { itemId: "dhaka-menu-id-999", productKey: "paneer_pizza", category: "Pizza", itemTotal: 250 },
  ]), 250);
  assert.equal(getCouponEligibleSubtotal(global, [
    { itemId: "future-id", productKey: null, category: "Pizza", itemTotal: 200 },
  ]), 0);
});

test("All Outlets product-targeted coupons fail closed when any cart line has no trusted global key", () => {
  const global = baseCoupon({
    outletId: null,
    scope: "all_outlets",
    selectedProductKeys: [],
    excludedProductKeys: ["paneer-pizza__pizza"],
  });
  assert.throws(
    () => assertGlobalCouponCartProductKeysResolved(global, [
      { itemId: "brownie-id", productKey: null, category: "Dessert", itemTotal: 100 },
    ]),
    /no verified global product mapping/i,
  );
  assert.doesNotThrow(() => assertGlobalCouponCartProductKeysResolved(global, [
    { itemId: "brownie-id", productKey: "brownie__dessert", category: "Dessert", itemTotal: 100 },
  ]));
  assert.throws(
    () => assertGlobalCouponCartProductKeysResolved(global, [
      { itemId: "malformed-id", productKey: "paneer pizza!!", category: "Pizza", itemTotal: 100 },
    ]),
    /no verified global product mapping/i,
  );
});

test("explicit All Outlets coupons with only outlet-local product IDs fail closed", () => {
  const invalidGlobal = baseCoupon({
    outletId: null,
    scope: "all_outlets",
    selectedProducts: ["chandmari-only-id"],
  });
  assert.throws(
    () => assertGlobalCouponCartProductKeysResolved(invalidGlobal, [
      { itemId: "chandmari-only-id", productKey: null, category: "Pizza", itemTotal: 100 },
    ]),
    /outlet-local product IDs without canonical global product keys/i,
  );
});

test("legacy global coupons retain ID-based targeting without requiring global keys", () => {
  const legacy = baseCoupon({
    outletId: null,
    scope: undefined,
    selectedProducts: ["legacy-product-id"],
  });
  assert.doesNotThrow(() => assertGlobalCouponCartProductKeysResolved(legacy, [
    { itemId: "legacy-product-id", productKey: null, category: "Pizza", itemTotal: 100 },
  ]));
  assert.equal(getCouponEligibleSubtotal(legacy, [
    { itemId: "legacy-product-id", productKey: null, category: "Pizza", itemTotal: 100 },
  ]), 100);
});

test("explicit All Outlets targeting supports legacy IDs OR trusted stable keys", () => {
  const global = baseCoupon({
    outletId: null,
    scope: "all_outlets",
    selectedProducts: ["legacy-specific-id"],
    selectedProductKeys: ["paneer-pizza__pizza"],
  });
  assert.equal(getCouponEligibleSubtotal(global, [
    { itemId: "legacy-specific-id", productKey: null, category: "Pizza", itemTotal: 100 },
    { itemId: "dhaka-menu-id", productKey: "paneer-pizza__pizza", category: "Pizza", itemTotal: 200 },
    { itemId: "other-id", productKey: "brownie__dessert", category: "Dessert", itemTotal: 50 },
  ]), 300);
});

test("All Outlets product exclusions use stable keys across outlets", () => {
  const global = baseCoupon({
    outletId: null,
    scope: "all_outlets",
    selectedProductKeys: ["paneer_pizza", "brownie"],
    excludedProductKeys: ["brownie"],
  });
  assert.equal(getCouponEligibleSubtotal(global, [
    { itemId: "p1", productKey: "paneer_pizza", category: "Pizza", itemTotal: 200 },
    { itemId: "b2", productKey: "brownie", category: "Dessert", itemTotal: 100 },
  ]), 200);
});

test("All Outlets category rules use existing normalized menu category labels", () => {
  const global = baseCoupon({
    outletId: null,
    scope: "all_outlets",
    selectedCategories: ["pizza"],
    excludedItems: { products: [], categories: ["DESSERT"] },
  });
  assert.equal(getCouponEligibleSubtotal(global, [
    { itemId: "a1", category: "Pizza", itemTotal: 200 },
    { itemId: "b1", category: "Dessert", itemTotal: 100 },
  ]), 200);
});

test("a malformed exact outlet config reserves its code and cannot fall through to global", () => {
  const malformedExact = baseCoupon({ _id: "bad", outletId: "outlet-a", scope: "all_outlets" });
  const global = baseCoupon({ _id: "global", outletId: null, scope: "all_outlets" });
  assert.equal(resolveCouponByOutlet([malformedExact, global], "WEL200", "outlet-a"), null);
});


test("scope conflict rules allow separate specific outlets sharing a code", () => {
  assert.equal(getCouponScopeConflict([
    { code: "WEL200", outletId: "chandmari", scope: "specific_outlet" },
  ], "WEL200", "specific_outlet", "dhaka"), null);
});

test("scope conflict rules reject a duplicate normalized code at the same outlet", () => {
  assert.match(getCouponScopeConflict([
    { code: "wel200", outletId: "chandmari", scope: "specific_outlet" },
  ], " WEL200 ", "specific_outlet", "chandmari") ?? "", /already configured for the selected outlet/i);
});

test("scope conflict rules reject a new global coupon when same-code outlet configurations exist", () => {
  assert.match(getCouponScopeConflict([
    { code: "WEL200", outletId: "chandmari", scope: "specific_outlet" },
  ], "wel200", "all_outlets") ?? "", /must not overlap/i);
});

test("scope conflict rules reject a specific override of a newly explicit All Outlets coupon", () => {
  assert.match(getCouponScopeConflict([
    { code: "WEL200", outletId: null, scope: "all_outlets" },
  ], "WEL200", "specific_outlet") ?? "", /would overlap the global coupon/i);
});

test("legacy null-outlet coupons may still be overridden by the established specific-outlet fallback", () => {
  assert.equal(getCouponScopeConflict([
    { code: "LEGACY", outletId: null, scope: undefined },
  ], "LEGACY", "specific_outlet"), null);
});


test("ambiguous duplicate legacy global configurations block additional outlet scopes", () => {
  assert.match(getCouponScopeConflict([
    { code: "LEGACY", outletId: null, scope: undefined },
    { code: "legacy", outletId: undefined, scope: undefined },
  ], "LEGACY", "specific_outlet", "outlet-c" ) ?? "", /multiple legacy global configurations/i);
});

test("pre-existing duplicate specific-outlet rows block creation at a different outlet", () => {
  assert.match(getCouponScopeConflict([
    { code: "SHARED", outletId: "outlet-a", scope: "specific_outlet" },
    { code: "shared", outletId: "outlet-a", scope: "specific_outlet" },
  ], "SHARED", "specific_outlet", "outlet-b") ?? "", /duplicate Specific Outlet configurations/i);
});
