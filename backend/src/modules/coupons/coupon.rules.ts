export type CouponRuleTargetItem = {
  itemId: unknown;
  category: string;
  itemTotal: number;
};

export type CouponRuleConfig = {
  _id?: unknown;
  code: string;
  outletId?: unknown | null;
  selectedProducts?: unknown[];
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
const normalizeCategory = (value: string): string => value.trim().toLowerCase();

/** Exclusion wins; when there are no explicit inclusions, all other orderable items qualify. */
export const getCouponEligibleSubtotal = (
  coupon: CouponRuleConfig,
  items: CouponRuleTargetItem[] | undefined,
): number => {
  if (!items?.length) return 0;

  const selectedProducts = new Set((coupon.selectedProducts ?? []).map(idText));
  const selectedCategories = new Set((coupon.selectedCategories ?? []).map(normalizeCategory));
  const excludedProducts = new Set((coupon.excludedItems?.products ?? []).map(idText));
  const excludedCategories = new Set((coupon.excludedItems?.categories ?? []).map(normalizeCategory));
  const hasSelection = selectedProducts.size > 0 || selectedCategories.size > 0;

  return items.reduce((sum, item) => {
    if (!Number.isFinite(item.itemTotal) || item.itemTotal <= 0) return sum;
    const itemId = idText(item.itemId);
    const category = normalizeCategory(item.category);
    if (excludedProducts.has(itemId) || excludedCategories.has(category)) return sum;
    const selected = !hasSelection || selectedProducts.has(itemId) || selectedCategories.has(category);
    return selected ? sum + item.itemTotal : sum;
  }, 0);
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
  const exact = matches.find((coupon) => coupon.outletId !== null && coupon.outletId !== undefined && idText(coupon.outletId) === outletId);
  if (exact) return exact;
  return matches.find((coupon) => coupon.outletId === null || coupon.outletId === undefined) ?? null;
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
