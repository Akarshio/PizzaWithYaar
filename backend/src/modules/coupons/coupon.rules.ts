export type CouponScope = "specific_outlet" | "all_outlets";

export type CouponRuleTargetItem = {
  itemId: unknown;
  productKey?: string | null;
  category: string;
  itemTotal: number;
};

export type CouponRuleConfig = {
  _id?: unknown;
  code: string;
  outletId?: unknown | null;
  scope?: CouponScope;
  selectedProducts?: unknown[];
  selectedProductKeys?: string[];
  excludedProductKeys?: string[];
  selectedCategories?: string[];
  excludedItems?: { products?: unknown[]; categories?: string[] } | null;
  discountType: "flat" | "percentage";
  discountValue: number;
  maxDiscount?: number | null;
  totalUsageLimit?: number | null;
  perCustomerLimit?: number | null;
};

export const normalizeCouponCode = (code: string): string =>
  code.trim().toUpperCase();

/**
 * Normalize the create-time campaign-selection contract. An explicit separate
 * choice must not be combined with a caller-supplied campaign ID; absent either
 * choice preserves the legacy default campaign resolution behavior.
 */
export const normalizeCouponCampaignSelection = (
  requestedCampaignId: unknown,
  separateCampaignValue: unknown,
): { campaignId?: string; separateCampaign: boolean } => {
  const campaignId = requestedCampaignId === null || requestedCampaignId === undefined
    ? ""
    : String(requestedCampaignId).trim();
  const separateCampaign = separateCampaignValue === true;

  if (campaignId && separateCampaign) {
    throw new Error("Choose either an existing shared campaign or a separate campaign, not both");
  }

  if (campaignId) return { campaignId, separateCampaign: false };
  return { separateCampaign };
};

const idText = (value: unknown): string => String(value ?? "");
const normalizeProductKey = (value: unknown): string => String(value ?? "").trim().toLowerCase();
const normalizeCategory = (value: string): string => value.trim().toLowerCase();

/**
 * Backward-compatible scope resolution: legacy documents with an outlet stay
 * outlet-specific; legacy null-outlet documents retain their prior global
 * fallback behavior. New writes persist an explicit scope.
 */
export const getEffectiveCouponScope = (coupon: { scope?: CouponScope; outletId?: unknown | null }): CouponScope =>
  coupon.scope ?? (coupon.outletId === null || coupon.outletId === undefined ? "all_outlets" : "specific_outlet");

export const couponAppliesToOutlet = (
  coupon: { scope?: CouponScope; outletId?: unknown | null },
  outletId: unknown,
): boolean => {
  const savedOutletId = idText(coupon.outletId);
  if (getEffectiveCouponScope(coupon) === "specific_outlet") {
    return Boolean(savedOutletId) && savedOutletId === idText(outletId);
  }
  return !savedOutletId;
};

/**
 * Prevent explicit scope combinations from shadowing one another. Legacy
 * null-outlet coupons are the one exception: Specific Outlet configs may
 * override them under the established exact-outlet-before-global fallback.
 */
export const getCouponScopeConflict = (
  existingConfigs: Array<{ code: string; scope?: CouponScope; outletId?: unknown | null }>,
  code: string,
  requestedScope: CouponScope,
  requestedOutletId?: unknown | null,
): string | null => {
  const normalized = normalizeCouponCode(code);
  const sameCode = existingConfigs.filter((config) => normalizeCouponCode(config.code) === normalized);
  if (!sameCode.length) return null;

  if (requestedScope === "all_outlets") {
    return "This coupon code already has a configuration. An All Outlets coupon must not overlap an outlet-specific or legacy configuration; use a different code or resolve the existing campaign explicitly.";
  }

  if (sameCode.some((config) => config.scope === "all_outlets")) {
    return "This code is already configured as All Outlets. A Specific Outlet configuration with the same code would overlap the global coupon.";
  }
  if (sameCode.some((config) => config.scope === "specific_outlet" && !config.outletId)) {
    return "This code has a malformed Specific Outlet configuration without an outlet. Reconcile it before creating another configuration.";
  }

  const existingSpecificOutletIds = sameCode
    .filter((config) => config.outletId !== null && config.outletId !== undefined)
    .map((config) => idText(config.outletId));
  if (new Set(existingSpecificOutletIds).size !== existingSpecificOutletIds.length) {
    return "This code already has duplicate Specific Outlet configurations. Reconcile the existing outlet conflict before creating another configuration.";
  }

  const legacyGlobalCount = sameCode.filter((config) =>
    config.scope === undefined && (config.outletId === null || config.outletId === undefined),
  ).length;
  if (legacyGlobalCount > 1) {
    return "This code has multiple legacy global configurations. Reconcile the existing ambiguity before adding another outlet configuration.";
  }

  const requestedOutlet = idText(requestedOutletId);
  if (requestedOutlet && sameCode.some((config) => idText(config.outletId) === requestedOutlet)) {
    return "This normalized coupon code is already configured for the selected outlet.";
  }

  // Legacy null-outlet coupons continue to provide the documented fallback;
  // a new outlet-specific configuration may override that fallback at its
  // exact outlet. Specific configs at different outlets may coexist.
  return null;
};

/** Exclusion wins; when there are no explicit inclusions, all other orderable items qualify. */
export const getCouponEligibleSubtotal = (
  coupon: CouponRuleConfig,
  items: CouponRuleTargetItem[] | undefined,
): number => {
  if (!items?.length) return 0;

  const usesStableGlobalProductKeys = coupon.scope === "all_outlets";
  // Legacy global coupons keep their historical outlet-specific product IDs.
  // Only new explicit all-outlet coupons use stable cross-outlet product keys.
  const selectedProducts = new Set((coupon.selectedProducts ?? []).map(idText));
  const selectedProductKeys = new Set((coupon.selectedProductKeys ?? []).map(normalizeProductKey));
  const selectedCategories = new Set((coupon.selectedCategories ?? []).map(normalizeCategory));
  const excludedProducts = new Set((coupon.excludedItems?.products ?? []).map(idText));
  const excludedProductKeys = new Set((coupon.excludedProductKeys ?? []).map(normalizeProductKey));
  const excludedCategories = new Set((coupon.excludedItems?.categories ?? []).map(normalizeCategory));
  const hasProductSelection = usesStableGlobalProductKeys
    ? selectedProducts.size > 0 || selectedProductKeys.size > 0
    : selectedProducts.size > 0;
  const hasSelection = hasProductSelection || selectedCategories.size > 0;

  return items.reduce((sum, item) => {
    if (!Number.isFinite(item.itemTotal) || item.itemTotal <= 0) return sum;
    const itemId = idText(item.itemId);
    const productKey = normalizeProductKey(item.productKey);
    const category = normalizeCategory(item.category);
    const excludedByProduct = usesStableGlobalProductKeys
      ? excludedProducts.has(itemId) || (Boolean(productKey) && excludedProductKeys.has(productKey))
      : excludedProducts.has(itemId);
    if (excludedByProduct || excludedCategories.has(category)) return sum;
    const selectedByProduct = usesStableGlobalProductKeys
      ? selectedProducts.has(itemId) || (Boolean(productKey) && selectedProductKeys.has(productKey))
      : selectedProducts.has(itemId);
    const selected = !hasSelection || selectedByProduct || selectedCategories.has(category);
    return selected ? sum + item.itemTotal : sum;
  }, 0);
};

/**
 * A new explicit All Outlets coupon that targets products requires every cart
 * line to have a trusted backend-resolved globalProductKey. A missing key is
 * not interpreted as "not selected" or "not excluded" because that could
 * accidentally discount a product whose identity is unresolved.
 */
export const assertGlobalCouponCartProductKeysResolved = (
  coupon: CouponRuleConfig,
  items: CouponRuleTargetItem[] | undefined,
): void => {
  if (coupon.scope !== "all_outlets") return;
  const hasStableProductKeys = Boolean(
    coupon.selectedProductKeys?.length || coupon.excludedProductKeys?.length,
  );
  const hasLegacyProductIds = Boolean(
    coupon.selectedProducts?.length || coupon.excludedItems?.products?.length,
  );
  if (hasLegacyProductIds && !hasStableProductKeys) {
    throw new Error(`All Outlets coupon ${coupon.code} contains outlet-local product IDs without canonical global product keys; resolve its targeting before applying it`);
  }
  if (!hasStableProductKeys) return;
  const unresolved = (items ?? []).filter((item) => {
    const productKey = normalizeProductKey(item.productKey);
    return !/^[a-z0-9][a-z0-9._-]{0,79}$/.test(productKey);
  });
  if (unresolved.length) {
    const itemIds = unresolved.map((item) => idText(item.itemId)).filter(Boolean);
    throw new Error(
      `This All Outlets coupon has product targeting, but ${unresolved.length} cart item(s) have no verified global product mapping${itemIds.length ? ` (menu IDs: ${itemIds.join(", ")})` : ""}. Resolve the outlet menu mapping before applying this coupon.`,
    );
  }
};

export const calculateCouponDiscount = (
  coupon: Pick<CouponRuleConfig, "discountType" | "discountValue" | "maxDiscount">,
  eligibleSubtotal: number,
): number => {
  if (!Number.isFinite(eligibleSubtotal) || eligibleSubtotal <= 0) return 0;
  let discount = coupon.discountType === "flat"
    ? coupon.discountValue
    : eligibleSubtotal * coupon.discountValue / 100;
  if (coupon.discountType === "percentage" && coupon.maxDiscount !== undefined && coupon.maxDiscount !== null) {
    discount = Math.min(discount, coupon.maxDiscount);
  }
  return Math.max(0, Math.min(discount, eligibleSubtotal));
};

/** Exact outlet configuration wins. Global fallback is considered only when no exact config exists. */
export const resolveCouponByOutlet = <T extends CouponRuleConfig>(
  coupons: T[],
  code: string,
  outletId: string,
): T | null => {
  const normalized = normalizeCouponCode(code);
  const matches = coupons.filter((coupon) => normalizeCouponCode(coupon.code) === normalized);
  const exact = matches.find((coupon) => idText(coupon.outletId) === idText(outletId));
  // An exact outlet config reserves the code even if its saved scope is corrupt;
  // do not silently fall through to a different global discount configuration.
  if (exact) return couponAppliesToOutlet(exact, outletId) ? exact : null;
  return matches.find((coupon) =>
    getEffectiveCouponScope(coupon) === "all_outlets" && couponAppliesToOutlet(coupon, outletId),
  ) ?? null;
};

/** Null means unlimited. An explicit invalid/zero limit fails closed instead of becoming unlimited. */
export const effectiveCampaignLimit = (limits: Array<number | null | undefined>): number | null => {
  const configured = limits.filter((limit): limit is number => limit !== null && limit !== undefined);
  if (configured.some((limit) => !Number.isFinite(limit) || limit < 1)) {
    throw new Error("Coupon campaign contains an invalid usage limit; reconcile configuration before redeeming");
  }
  return configured.length ? Math.min(...configured) : null;
};


export type CouponCampaignUsageState = {
  usedCount: number;
  customerUsedCount: number;
  totalUsageLimit: number | null;
  perCustomerLimit: number | null;
};

/** Validates canonical campaign counters, independent of which outlet config was selected. */
export const assertCampaignUsageEligible = (usage: CouponCampaignUsageState): void => {
  if (usage.totalUsageLimit !== null && usage.usedCount >= usage.totalUsageLimit) {
    throw new Error("Coupon campaign usage limit has been reached");
  }
  if (usage.perCustomerLimit !== null && usage.customerUsedCount >= usage.perCustomerLimit) {
    throw new Error("You have already used this coupon the maximum number of times for this campaign");
  }
};
