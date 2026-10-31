export type PhoneNumberOfferCalculationMode = "direct" | "divisor";
export type PhoneNumberOfferScope = "specific_outlet" | "all_outlets";
export type PhoneNumberOfferAudience =
  | "all"
  | "new_users"
  | "existing_customers"
  | "inactive_30d"
  | "segment";
export type PhoneNumberOfferSegment = "never_ordered" | "frequent" | "high_value";
export type PhoneNumberOfferFulfillment = "delivery" | "takeaway";
export type PhoneNumberOfferWeekday =
  | "monday" | "tuesday" | "wednesday" | "thursday"
  | "friday" | "saturday" | "sunday";

export type PhoneNumberOfferTargetItem = {
  itemId: unknown;
  productKey?: string | null;
  category: string;
  itemTotal: number;
};

export type PhoneNumberOfferTargetConfig = {
  scope: PhoneNumberOfferScope;
  selectedProducts?: unknown[];
  excludedProducts?: unknown[];
  selectedProductKeys?: string[];
  excludedProductKeys?: string[];
  selectedCategories?: string[];
  excludedCategories?: string[];
};

const idText = (value: unknown) => String(value ?? "");
const normalizeKey = (value: unknown) => String(value ?? "").trim().toLowerCase();
const normalizeCategory = (value: unknown) => String(value ?? "").trim().toLowerCase();

export const normalizePhoneDigits = (phone: unknown): string => {
  const digits = String(phone ?? "").replace(/\D/g, "");
  const normalized = digits.length === 12 && digits.startsWith("91") ? digits.slice(2) : digits;
  if (!/^\d{10}$/.test(normalized)) {
    throw new Error("A verified 10-digit registered phone number is required");
  }
  return normalized;
};

export const getPhoneNumberDiscountPercent = (
  phone: unknown,
  mode: PhoneNumberOfferCalculationMode,
  divisor?: number | null,
): number => {
  const normalizedPhone = normalizePhoneDigits(phone);
  const lastTwoDigits = Number(normalizedPhone.slice(-2));
  if (mode === "direct") return lastTwoDigits;
  if (mode !== "divisor") throw new Error("Invalid phone-number offer calculation mode");
  if (!Number.isInteger(divisor) || Number(divisor) <= 0) {
    throw new Error("Divisor must be a positive integer greater than zero");
  }
  return lastTwoDigits / Number(divisor);
};

export const roundPhoneOfferMoney = (value: number): number =>
  Math.round(Math.max(0, value) * 100) / 100;

export const isPhoneNumberOfferEligibleSubtotalWithinLimits = (
  eligibleSubtotal: number,
  minimum: number,
  maximum?: number | null,
): boolean => Number.isFinite(eligibleSubtotal) &&
  eligibleSubtotal > 0 &&
  eligibleSubtotal >= minimum &&
  (maximum == null || eligibleSubtotal <= maximum);

export const calculatePhoneNumberOfferDiscount = (
  eligibleSubtotal: number,
  discountPercent: number,
): number => {
  if (!Number.isFinite(eligibleSubtotal) || eligibleSubtotal <= 0) return 0;
  if (!Number.isFinite(discountPercent) || discountPercent <= 0) return 0;
  return roundPhoneOfferMoney((eligibleSubtotal * discountPercent) / 100);
};

/** Exclusion wins; explicit product/category selections use the same OR semantics as Customer Coupons. */
export const getPhoneNumberOfferEligibleSubtotal = (
  offer: PhoneNumberOfferTargetConfig,
  items: PhoneNumberOfferTargetItem[],
): number => {
  const selectedProducts = new Set((offer.selectedProducts ?? []).map(idText));
  const excludedProducts = new Set((offer.excludedProducts ?? []).map(idText));
  const selectedProductKeys = new Set((offer.selectedProductKeys ?? []).map(normalizeKey));
  const excludedProductKeys = new Set((offer.excludedProductKeys ?? []).map(normalizeKey));
  const selectedCategories = new Set((offer.selectedCategories ?? []).map(normalizeCategory));
  const excludedCategories = new Set((offer.excludedCategories ?? []).map(normalizeCategory));
  const usesGlobalKeys = offer.scope === "all_outlets";
  const hasProductSelection = usesGlobalKeys
    ? selectedProductKeys.size > 0
    : selectedProducts.size > 0;
  const hasSelection = hasProductSelection || selectedCategories.size > 0;

  return items.reduce((sum, item) => {
    const amount = Number(item.itemTotal);
    if (!Number.isFinite(amount) || amount <= 0) return sum;
    const itemId = idText(item.itemId);
    const productKey = normalizeKey(item.productKey);
    const category = normalizeCategory(item.category);
    const excluded = excludedCategories.has(category) || (
      usesGlobalKeys
        ? Boolean(productKey) && excludedProductKeys.has(productKey)
        : excludedProducts.has(itemId)
    );
    if (excluded) return sum;
    const selected = !hasSelection || (
      (usesGlobalKeys
        ? Boolean(productKey) && selectedProductKeys.has(productKey)
        : selectedProducts.has(itemId)) || selectedCategories.has(category)
    );
    return selected ? sum + amount : sum;
  }, 0);
};

/**
 * Validate the offer's configured globalProductKey coverage, then evaluate each
 * cart line independently. An unrelated cart line without globalProductKey is
 * not a mapping-coverage failure; it is simply evaluated by the existing
 * product/category inclusion and exclusion rules below.
 */
export const getPhoneNumberOfferEligibleSubtotalAfterCoverageValidation = async (
  offer: PhoneNumberOfferTargetConfig,
  items: PhoneNumberOfferTargetItem[],
  validateConfiguredGlobalCoverage: () => Promise<void>,
): Promise<number> => {
  const configuredGlobalKeys = [
    ...(offer.selectedProductKeys ?? []),
    ...(offer.excludedProductKeys ?? []),
  ];
  if (offer.scope === "all_outlets" && configuredGlobalKeys.length > 0) {
    await validateConfiguredGlobalCoverage();
  }
  return getPhoneNumberOfferEligibleSubtotal(offer, items);
};

const getIndiaDateParts = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    year: "numeric", month: "2-digit", day: "2-digit",
    weekday: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return {
    date: `${value("year")}-${value("month")}-${value("day")}`,
    weekday: value("weekday").toLowerCase() as PhoneNumberOfferWeekday,
    time: `${value("hour")}:${value("minute")}`,
  };
};

export const isPhoneNumberOfferScheduledNow = (
  offer: {
    startDate: string;
    endDate: string;
    weekdays: PhoneNumberOfferWeekday[];
    dailyStartTime: string;
    dailyEndTime: string;
  },
  now = new Date(),
): boolean => {
  const local = getIndiaDateParts(now);
  return local.date >= offer.startDate &&
    local.date <= offer.endDate &&
    offer.weekdays.includes(local.weekday) &&
    local.time >= offer.dailyStartTime &&
    local.time <= offer.dailyEndTime;
};

export const comparePhoneNumberOfferCandidates = <T extends {
  discountAmount: number;
  createdAt?: Date | string;
  id: string;
}>(left: T, right: T): number => {
  if (right.discountAmount !== left.discountAmount) {
    return right.discountAmount - left.discountAmount;
  }
  const leftCreated = new Date(left.createdAt ?? 0).getTime();
  const rightCreated = new Date(right.createdAt ?? 0).getTime();
  if (leftCreated !== rightCreated) return leftCreated - rightCreated;
  return left.id.localeCompare(right.id);
};
