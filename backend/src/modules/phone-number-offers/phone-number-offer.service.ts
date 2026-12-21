import mongoose from "mongoose";
import Customer from "../customers/customer.model.js";
import { MenuItem } from "../menu/menu.model.js";
import { Outlet } from "../outlets/outlet.model.js";
import { Order } from "../orders/order.model.js";
import { actualCustomerOrderQuery, hasActualCustomerOrder } from "../orders/customer-order-eligibility.service.js";
import { assertGlobalProductCoverageForActivation, assertGlobalProductCoverageForOutlet } from "../menu/globalProductCoverage.service.js";
import { normalizeCustomerPhone } from "../customers/customerCodRestriction.service.js";
import { PhoneNumberOffer, type IPhoneNumberOffer } from "./phone-number-offer.model.js";
import { PhoneNumberOfferCustomerUsage } from "./phone-number-offer-usage.model.js";
import { PhoneNumberOfferRedemption } from "./phone-number-offer-redemption.model.js";
import { PhoneNumberOfferDeviceUsage } from "./phone-number-offer-device-usage.model.js";
import { assertPhoneNumberOfferDeviceHmacConfigured } from "../customers/phoneNumberOfferDeviceIdentity.js";
import {
  calculatePhoneNumberOfferDiscount,
  comparePhoneNumberOfferCandidates,
  getPhoneNumberDiscountPercent,
  getPhoneNumberOfferEligibleSubtotalAfterCoverageValidation,
  isPhoneNumberOfferEligibleSubtotalWithinLimits,
  isPhoneNumberOfferScheduledNow,
  type PhoneNumberOfferAudience,
  type PhoneNumberOfferFulfillment,
  type PhoneNumberOfferSegment,
  type PhoneNumberOfferTargetItem,
  type PhoneNumberOfferWeekday,
} from "./phone-number-offer.rules.js";

const toObjectId = (value: unknown, label: string) => {
  const text = String(value ?? "").trim();
  if (!mongoose.isValidObjectId(text)) throw new Error(`Invalid ${label}`);
  return new mongoose.Types.ObjectId(text);
};
const stringArray = (value: unknown): string[] => Array.isArray(value)
  ? [...new Set(value.map((item) => String(item ?? "").trim()).filter(Boolean))]
  : [];
const idArray = (value: unknown): mongoose.Types.ObjectId[] => {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((item) => toObjectId(item, "MenuItem ID").toString()))]
    .map((id) => new mongoose.Types.ObjectId(id));
};
const normalizeCategoryList = (value: unknown) => stringArray(value).map((item) => item.toLowerCase());
const roundMoney = (value: number) => Math.round(Math.max(0, value) * 100) / 100;

export class PhoneNumberOfferDeviceRestrictionError extends Error {
  constructor(
    readonly code:
      | "PHONE_NUMBER_OFFER_DEVICE_IDENTITY_UNAVAILABLE"
      | "PHONE_NUMBER_OFFER_DEVICE_ALREADY_REDEEMED",
    message: string,
  ) {
    super(message);
    this.name = "PhoneNumberOfferDeviceRestrictionError";
  }
}

const DEVICE_IDENTITY_UNAVAILABLE_MESSAGE =
  "This Phone Number Offer is unavailable because we couldn't verify this Android device. You can continue checkout without this offer.";
const DEVICE_ALREADY_REDEEMED_MESSAGE =
  "This Phone Number Offer has already been redeemed on this device.";

export const assertPhoneNumberOfferDeviceRedemptionAllowed = async (
  offerId: string,
  deviceIdentityHash: string | null | undefined,
  session?: mongoose.ClientSession,
): Promise<void> => {
  const query = PhoneNumberOffer.findById(toObjectId(offerId, "phone number offer ID"));
  if (session) query.session(session);
  const offer = await query;
  if (!offer?.deviceRedemptionRestriction) return;
  if (!deviceIdentityHash) {
    throw new PhoneNumberOfferDeviceRestrictionError(
      "PHONE_NUMBER_OFFER_DEVICE_IDENTITY_UNAVAILABLE",
      DEVICE_IDENTITY_UNAVAILABLE_MESSAGE,
    );
  }

  const usageQuery = PhoneNumberOfferDeviceUsage.findOne({
    offerId: offer._id,
    deviceIdentityHash,
  }).select("_id orderId");
  if (session) usageQuery.session(session);
  const usage = await usageQuery;
  if (usage) {
    throw new PhoneNumberOfferDeviceRestrictionError(
      "PHONE_NUMBER_OFFER_DEVICE_ALREADY_REDEEMED",
      DEVICE_ALREADY_REDEEMED_MESSAGE,
    );
  }
};
const isValidCalendarDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year!, month! - 1, day!));
  return parsed.toISOString().slice(0, 10) === value;
};

export type PhoneNumberOfferAdminInput = {
  name: string;
  description?: string;
  active?: boolean;
  scope: "specific_outlet" | "all_outlets";
  outletId?: string | null;
  calculationMode: "direct" | "divisor";
  divisor?: number | null;
  selectedProducts?: string[];
  excludedProducts?: string[];
  selectedProductKeys?: string[];
  excludedProductKeys?: string[];
  selectedCategories?: string[];
  excludedCategories?: string[];
  minEligibleOrderValue?: number;
  maxEligibleOrderValue?: number | null;
  audience?: PhoneNumberOfferAudience;
  audienceSegment?: PhoneNumberOfferSegment | null;
  totalUsageLimit?: number | null;
  perCustomerLimit?: number | null;
  deviceRedemptionRestriction?: boolean;
  weekdays?: PhoneNumberOfferWeekday[];
  startDate: string;
  endDate: string;
  dailyStartTime: string;
  dailyEndTime: string;
  fulfillmentTypes: PhoneNumberOfferFulfillment[];
  pushNotificationTitle: string;
  pushNotificationBody: string;
};

const normalizeAdminInput = (input: PhoneNumberOfferAdminInput) => {
  const name = String(input.name ?? "").trim();
  if (!name) throw new Error("Offer name is required");
  if (name.length > 120) throw new Error("Offer name must be 120 characters or less");
  if (input.scope !== "specific_outlet" && input.scope !== "all_outlets") throw new Error("Select a valid outlet scope");
  if (input.calculationMode !== "direct" && input.calculationMode !== "divisor") throw new Error("Select a valid calculation mode");
  const divisor = input.calculationMode === "divisor" ? Number(input.divisor) : null;
  if (input.calculationMode === "divisor" && (!Number.isInteger(divisor) || Number(divisor) <= 0)) {
    throw new Error("Divisor must be a positive integer greater than zero");
  }
  if (!isValidCalendarDate(input.startDate) || !isValidCalendarDate(input.endDate) || input.startDate > input.endDate) {
    throw new Error("Enter a valid start date and end date");
  }
  const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  if (!timePattern.test(input.dailyStartTime) || !timePattern.test(input.dailyEndTime) || input.dailyStartTime > input.dailyEndTime) {
    throw new Error("Enter a valid daily time range; overnight ranges are not supported");
  }
  const weekdays = (input.weekdays ?? []) as PhoneNumberOfferWeekday[];
  const validWeekdays = new Set(["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]);
  if (!weekdays.length || weekdays.some((day) => !validWeekdays.has(day))) throw new Error("Select at least one valid weekday");
  const fulfillmentTypes = [...new Set(input.fulfillmentTypes ?? [])];
  if (!fulfillmentTypes.length || fulfillmentTypes.some((type) => type !== "delivery" && type !== "takeaway")) {
    throw new Error("Select Home Delivery, Takeaway, or both");
  }
  const audience = input.audience ?? "all";
  if (!["all", "new_users", "existing_customers", "inactive_30d", "segment"].includes(audience)) throw new Error("Invalid customer audience");
  const audienceSegment = audience === "segment" ? input.audienceSegment ?? null : null;
  if (audience === "segment" && !["never_ordered", "frequent", "high_value"].includes(String(audienceSegment))) {
    throw new Error("Select a supported customer segment");
  }
  const minEligibleOrderValue = Number(input.minEligibleOrderValue ?? 0);
  const maxInput = input.maxEligibleOrderValue;
  const maxEligibleOrderValue = maxInput == null || String(maxInput).trim() === ""
    ? null
    : Number(maxInput);
  if (!Number.isFinite(minEligibleOrderValue) || minEligibleOrderValue < 0) throw new Error("Minimum eligible order value must be zero or greater");
  if (maxEligibleOrderValue !== null && (!Number.isFinite(maxEligibleOrderValue) || maxEligibleOrderValue < minEligibleOrderValue)) {
    throw new Error("Maximum eligible order value must be greater than or equal to the minimum");
  }
  if (input.deviceRedemptionRestriction !== undefined && typeof input.deviceRedemptionRestriction !== "boolean") {
    throw new Error("Device Redemption Restriction must be ON or OFF");
  }
  const totalUsageLimit = input.totalUsageLimit == null || String(input.totalUsageLimit).trim() === "" ? null : Number(input.totalUsageLimit);
  const perCustomerLimit = input.perCustomerLimit == null || String(input.perCustomerLimit).trim() === "" ? null : Number(input.perCustomerLimit);
  if (totalUsageLimit !== null && (!Number.isInteger(totalUsageLimit) || totalUsageLimit < 1)) throw new Error("Total usage limit must be a positive integer or unlimited");
  if (perCustomerLimit !== null && (!Number.isInteger(perCustomerLimit) || perCustomerLimit < 1)) throw new Error("Per-customer usage limit must be a positive integer or unlimited");
  const outletId = input.scope === "specific_outlet" ? toObjectId(input.outletId, "outlet ID") : null;
  const selectedProducts = idArray(input.selectedProducts);
  const excludedProducts = idArray(input.excludedProducts);
  const selectedProductKeys = stringArray(input.selectedProductKeys).map((key) => key.toLowerCase());
  const excludedProductKeys = stringArray(input.excludedProductKeys).map((key) => key.toLowerCase());
  if (input.scope === "specific_outlet" && (selectedProductKeys.length || excludedProductKeys.length)) {
    throw new Error("Specific Outlet offers must use outlet-specific MenuItem IDs, not global product keys");
  }
  if (input.scope === "all_outlets" && (selectedProducts.length || excludedProducts.length)) {
    throw new Error("All Outlets offers must use globalProductKey, not outlet-specific MenuItem IDs");
  }
  if (input.scope === "all_outlets" && (selectedProductKeys.some((key) => !key) || excludedProductKeys.some((key) => !key))) {
    throw new Error("All Outlets product keys cannot be empty");
  }
  const pushNotificationTitle = String(input.pushNotificationTitle ?? "").trim();
  const pushNotificationBody = String(input.pushNotificationBody ?? "").trim();
  if (pushNotificationTitle.length > 80 || pushNotificationBody.length > 240) throw new Error("Push title/message exceeds the allowed length");

  return {
    name,
    description: String(input.description ?? "").trim().slice(0, 500),
    // New offers are inactive unless the Admin explicitly opts in.
    active: input.active === true,
    scope: input.scope,
    outletId,
    calculationMode: input.calculationMode,
    divisor,
    selectedProducts,
    excludedProducts,
    selectedProductKeys,
    excludedProductKeys,
    selectedCategories: normalizeCategoryList(input.selectedCategories),
    excludedCategories: normalizeCategoryList(input.excludedCategories),
    minEligibleOrderValue: roundMoney(minEligibleOrderValue),
    maxEligibleOrderValue: maxEligibleOrderValue === null ? null : roundMoney(maxEligibleOrderValue),
    audience,
    audienceSegment,
    totalUsageLimit,
    perCustomerLimit,
    deviceRedemptionRestriction: input.deviceRedemptionRestriction === true,
    weekdays: [...new Set(weekdays)],
    startDate: input.startDate,
    endDate: input.endDate,
    dailyStartTime: input.dailyStartTime,
    dailyEndTime: input.dailyEndTime,
    timezone: "Asia/Kolkata" as const,
    fulfillmentTypes,
    pushNotificationTitle,
    pushNotificationBody,
  };
};

const validateTargetConfiguration = async (payload: ReturnType<typeof normalizeAdminInput>) => {
  if (payload.deviceRedemptionRestriction) {
    assertPhoneNumberOfferDeviceHmacConfigured();
    await Promise.all([
      PhoneNumberOfferDeviceUsage.collection.createIndex(
        { offerId: 1, deviceIdentityHash: 1 },
        { unique: true, name: "phone_offer_device_usage_unique" },
      ),
      PhoneNumberOfferDeviceUsage.collection.createIndex(
        { offerId: 1, orderId: 1 },
        { name: "phone_offer_device_usage_order" },
      ),
    ]);
  }
  const categories = [...payload.selectedCategories, ...payload.excludedCategories];
  if (payload.scope === "specific_outlet") {
    const outlet = await Outlet.findOne({ _id: payload.outletId, active: true }).select("_id").lean();
    if (!outlet) throw new Error("Selected outlet does not exist or is inactive");
    const ids = [...payload.selectedProducts, ...payload.excludedProducts];
    if (ids.length) {
      const matches = await MenuItem.find({ _id: { $in: ids }, outletId: payload.outletId }).select("_id").lean();
      const found = new Set(matches.map((item) => item._id.toString()));
      const invalid = ids.filter((id) => !found.has(id.toString()));
      if (invalid.length) throw new Error("Every selected/excluded product must belong to the configured outlet");
    }
    if (categories.length) {
      const known = await MenuItem.distinct("category", { outletId: payload.outletId, active: true });
      const normalized = new Set(known.map((value) => String(value).trim().toLowerCase()));
      if (categories.some((category) => !normalized.has(category))) throw new Error("Selected/excluded category does not exist in the configured outlet");
    }
    return;
  }
  if (categories.length) {
    const known = await MenuItem.distinct("category", { active: true });
    const normalized = new Set(known.map((value) => String(value).trim().toLowerCase()));
    if (categories.some((category) => !normalized.has(category))) throw new Error("Selected/excluded category does not exist in any active outlet");
  }
  const keys = [...payload.selectedProductKeys, ...payload.excludedProductKeys];
  if (payload.active && keys.length) {
    await assertGlobalProductCoverageForActivation(`Phone Number Offer: ${payload.name}`, payload.selectedProductKeys, payload.excludedProductKeys);
  }
};

const hasActualOrder = async (customerId: mongoose.Types.ObjectId, session?: mongoose.ClientSession) =>
  hasActualCustomerOrder(customerId, undefined, session);

const isAudienceEligible = async (
  offer: Pick<IPhoneNumberOffer, "audience" | "audienceSegment">,
  customer: { _id: mongoose.Types.ObjectId; createdAt?: Date },
  session?: mongoose.ClientSession,
): Promise<boolean> => {
  if (offer.audience === "all") return true;
  if (offer.audience === "new_users") {
    const createdAt = customer.createdAt ? new Date(customer.createdAt).getTime() : 0;
    return createdAt >= Date.now() - 7 * 24 * 60 * 60 * 1000;
  }
  const hasOrder = await hasActualOrder(customer._id, session);
  if (offer.audience === "existing_customers") return hasOrder;
  if (offer.audience === "inactive_30d") {
    if (!hasOrder) return false;
    const latest = await Order.findOne(actualCustomerOrderQuery(customer._id)).sort({ createdAt: -1 }).select("createdAt").session(session ?? null).lean();
    return Boolean(latest && new Date(latest.createdAt).getTime() < Date.now() - 30 * 24 * 60 * 60 * 1000);
  }
  if (offer.audience === "segment") {
    if (offer.audienceSegment === "never_ordered") return !hasOrder;
    const match = actualCustomerOrderQuery(customer._id);
    const aggregate = Order.aggregate([
      { $match: match },
      { $group: { _id: null, count: { $sum: 1 }, spend: { $sum: "$total" } } },
    ]);
    if (session) aggregate.session(session);
    const [row] = await aggregate;
    if (offer.audienceSegment === "frequent") return Number(row?.count ?? 0) >= 3;
    if (offer.audienceSegment === "high_value") return Number(row?.spend ?? 0) >= 1000;
  }
  return false;
};

export type PhoneNumberOfferPreviewContext = {
  customerId: string | mongoose.Types.ObjectId;
  outletId: string;
  fulfillmentType: PhoneNumberOfferFulfillment;
  subtotal: number;
  items: PhoneNumberOfferTargetItem[];
  phone?: string;
  /** Derived from the authenticated server-side CustomerSession, never from request JSON. */
  deviceIdentityHash?: string | null;
  session?: mongoose.ClientSession;
  now?: Date;
};

export type PhoneNumberOfferCalculation = {
  offer: InstanceType<typeof PhoneNumberOffer>;
  discountPercent: number;
  eligibleSubtotal: number;
  discountAmount: number;
};

const evaluateOffer = async (
  offer: InstanceType<typeof PhoneNumberOffer>,
  context: PhoneNumberOfferPreviewContext,
  customer: InstanceType<typeof Customer>,
  ignoreDeviceRestriction = false,
): Promise<PhoneNumberOfferCalculation | null> => {
  const now = context.now ?? new Date();
  if (!offer.active || !offer.fulfillmentTypes.includes(context.fulfillmentType)) return null;
  if (offer.scope === "specific_outlet" && String(offer.outletId) !== String(context.outletId)) return null;
  if (!isPhoneNumberOfferScheduledNow(offer, now)) return null;
  if (!(await isAudienceEligible(offer, customer, context.session))) return null;
  if (offer.totalUsageLimit != null && offer.usedCount >= offer.totalUsageLimit) return null;

  const customerUsageQuery = PhoneNumberOfferCustomerUsage.findOne({ offerId: offer._id, customerId: customer._id });
  if (context.session) customerUsageQuery.session(context.session);
  const customerUsage = await customerUsageQuery;
  if (offer.perCustomerLimit != null && Number(customerUsage?.usedCount ?? 0) >= offer.perCustomerLimit) return null;

  if (offer.deviceRedemptionRestriction && !ignoreDeviceRestriction) {
    if (!context.deviceIdentityHash) return null;
    const deviceUsageQuery = PhoneNumberOfferDeviceUsage.findOne({
      offerId: offer._id,
      deviceIdentityHash: context.deviceIdentityHash,
    }).select("_id");
    if (context.session) deviceUsageQuery.session(context.session);
    if (await deviceUsageQuery) return null;
  }

  let eligibleSubtotalBeforeRounding: number;
  try {
    eligibleSubtotalBeforeRounding = await getPhoneNumberOfferEligibleSubtotalAfterCoverageValidation(
      offer,
      context.items,
      () => assertGlobalProductCoverageForOutlet({
        code: `Phone Number Offer: ${offer.name}`,
        selectedProductKeys: offer.selectedProductKeys,
        excludedProductKeys: offer.excludedProductKeys,
      }, context.outletId, context.session),
    );
  } catch (error) {
    // Only unresolved coverage for a configured globalProductKey makes this
    // offer ineligible. Unmapped unrelated cart lines are handled individually
    // by product/category targeting and do not invalidate the mixed cart.
    if (error instanceof Error && error.message.startsWith("Coupon Phone Number Offer:")) return null;
    throw error;
  }

  const eligibleSubtotal = roundMoney(eligibleSubtotalBeforeRounding);
  if (!isPhoneNumberOfferEligibleSubtotalWithinLimits(
    eligibleSubtotal,
    offer.minEligibleOrderValue,
    offer.maxEligibleOrderValue,
  )) return null;

  if (offer.calculationMode === "divisor" && (!Number.isInteger(offer.divisor) || Number(offer.divisor) <= 0)) return null;
  if (offer.calculationMode !== "direct" && offer.calculationMode !== "divisor") return null;
  const discountPercent = getPhoneNumberDiscountPercent(customer.phone, offer.calculationMode, offer.divisor);
  const discountAmount = calculatePhoneNumberOfferDiscount(eligibleSubtotal, discountPercent);
  if (discountPercent <= 0 || discountAmount <= 0) return null;
  return { offer, discountPercent, eligibleSubtotal, discountAmount };
};

export const getBestPhoneNumberOfferForCart = async (
  context: PhoneNumberOfferPreviewContext,
  options: { ignoreDeviceRestriction?: boolean } = {},
): Promise<PhoneNumberOfferCalculation | null> => {
  const customerId = toObjectId(context.customerId, "customer ID");
  const outletId = toObjectId(context.outletId, "outlet ID");
  const customer = await Customer.findOne({ _id: customerId, active: true }).session(context.session ?? null);
  if (!customer) throw new Error("Customer account is unavailable");
  // The phone is loaded only from the authenticated customer's database record.
  // Legacy/malformed records are simply ineligible for this offer and must not
  // break the customer's ordinary coupon/checkout path.
  try {
    normalizeCustomerPhone(customer.phone);
  } catch (error) {
    if (error instanceof Error && error.message === "Valid 10-digit Indian phone number is required") return null;
    throw error;
  }
  const outlet = await Outlet.findOne({ _id: outletId, active: true }).session(context.session ?? null).lean();
  if (!outlet) return null;
  if (context.fulfillmentType === "delivery" && outlet.deliveryEnabled === false) return null;

  const offersQuery = PhoneNumberOffer.find({
    active: true,
    $or: [
      { scope: "all_outlets", outletId: null },
      { scope: "specific_outlet", outletId },
    ],
  }).sort({ createdAt: 1, _id: 1 });
  if (context.session) offersQuery.session(context.session);
  const offers = await offersQuery;
  const candidates: Array<PhoneNumberOfferCalculation & { id: string; createdAt: Date }> = [];
  for (const offer of offers) {
    const result = await evaluateOffer(
      offer,
      { ...context, customerId, outletId: String(outletId) },
      customer,
      options.ignoreDeviceRestriction === true,
    );
    if (result) candidates.push({ ...result, id: offer._id.toString(), createdAt: offer.createdAt });
  }
  candidates.sort(comparePhoneNumberOfferCandidates);
  return candidates[0] ?? null;
};

export const previewPhoneNumberOffer = async (context: PhoneNumberOfferPreviewContext) => {
  const result = await getBestPhoneNumberOfferForCart(context);
  if (!result) {
    // If the only otherwise-applicable offer is device-restricted, provide a
    // safe explanatory response without exposing the device hash or history.
    const candidate = await getBestPhoneNumberOfferForCart(context, {
      ignoreDeviceRestriction: true,
    });
    if (candidate?.offer.deviceRedemptionRestriction) {
      if (!context.deviceIdentityHash) {
        return {
          offer: null,
          deviceRestrictionNotice: {
            code: "PHONE_NUMBER_OFFER_DEVICE_IDENTITY_UNAVAILABLE",
            message: DEVICE_IDENTITY_UNAVAILABLE_MESSAGE,
          },
        };
      }
      const existingUsageQuery = PhoneNumberOfferDeviceUsage.findOne({
        offerId: candidate.offer._id,
        deviceIdentityHash: context.deviceIdentityHash,
      }).select("_id");
      if (context.session) existingUsageQuery.session(context.session);
      if (await existingUsageQuery) {
        return {
          offer: null,
          deviceRestrictionNotice: {
            code: "PHONE_NUMBER_OFFER_DEVICE_ALREADY_REDEEMED",
            message: DEVICE_ALREADY_REDEEMED_MESSAGE,
          },
        };
      }
    }
    return null;
  }
  return {
    offer: {
      id: result.offer._id.toString(),
      name: result.offer.name,
      description: result.offer.description,
      scope: result.offer.scope,
      outletId: result.offer.outletId?.toString() ?? null,
      deviceRedemptionRestriction: result.offer.deviceRedemptionRestriction === true,
    },
    discountPercent: result.discountPercent,
    eligibleSubtotal: result.eligibleSubtotal,
    discountAmount: result.discountAmount,
  };
};

export const claimPhoneNumberOfferForOrder = async (
  session: mongoose.ClientSession,
  data: PhoneNumberOfferPreviewContext & {
    offerId: string;
    orderId: mongoose.Types.ObjectId;
    orderReference: string;
    expectedDiscount: number;
    expectedDiscountPercent: number;
    expectedEligibleSubtotal: number;
  },
) => {
  const offerId = toObjectId(data.offerId, "phone number offer ID");
  const existing = await PhoneNumberOfferRedemption.findOne({ offerId, orderId: data.orderId }).session(session);
  if (existing) {
    if (existing.customerId.toString() !== String(data.customerId)) throw new Error("Phone Number Offer redemption order/customer mismatch");
    return existing;
  }
  const best = await getBestPhoneNumberOfferForCart({ ...data, session });
  if (!best || best.offer._id.toString() !== offerId.toString()) {
    throw new Error("Phone Number Offer eligibility changed during checkout; please refresh your cart");
  }
  if (
    Math.abs(best.discountAmount - data.expectedDiscount) > 0.01 ||
    Math.abs(best.discountPercent - data.expectedDiscountPercent) > 0.0000001 ||
    Math.abs(best.eligibleSubtotal - data.expectedEligibleSubtotal) > 0.01
  ) {
    throw new Error("Phone Number Offer benefit changed during checkout; please refresh your cart");
  }

  if (best.offer.deviceRedemptionRestriction) {
    if (!data.deviceIdentityHash) {
      throw new PhoneNumberOfferDeviceRestrictionError(
        "PHONE_NUMBER_OFFER_DEVICE_IDENTITY_UNAVAILABLE",
        DEVICE_IDENTITY_UNAVAILABLE_MESSAGE,
      );
    }

    const existingDeviceUsage = await PhoneNumberOfferDeviceUsage.findOne({
      offerId,
      deviceIdentityHash: data.deviceIdentityHash,
    }).session(session);
    if (existingDeviceUsage && existingDeviceUsage.orderId.toString() !== data.orderId.toString()) {
      throw new PhoneNumberOfferDeviceRestrictionError(
        "PHONE_NUMBER_OFFER_DEVICE_ALREADY_REDEEMED",
        DEVICE_ALREADY_REDEEMED_MESSAGE,
      );
    }

    if (!existingDeviceUsage) {
      try {
        await PhoneNumberOfferDeviceUsage.create([{
          offerId,
          deviceIdentityHash: data.deviceIdentityHash,
          customerId: toObjectId(data.customerId, "customer ID"),
          orderId: data.orderId,
          orderReference: data.orderReference,
          status: "redeemed",
          redeemedAt: new Date(),
        }], { session });
      } catch (error) {
        const duplicateKey =
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          (error as { code?: unknown }).code === 11000;
        if (duplicateKey) {
          throw new PhoneNumberOfferDeviceRestrictionError(
            "PHONE_NUMBER_OFFER_DEVICE_ALREADY_REDEEMED",
            DEVICE_ALREADY_REDEEMED_MESSAGE,
          );
        }
        throw error;
      }
    }
  }

  const offerFilter: Record<string, unknown> = { _id: offerId, active: true };
  if (best.offer.totalUsageLimit != null) offerFilter.usedCount = { $lt: best.offer.totalUsageLimit };
  const claimedOffer = await PhoneNumberOffer.findOneAndUpdate(
    offerFilter,
    { $inc: { usedCount: 1 } },
    { new: true, session },
  );
  if (!claimedOffer) throw new Error("Phone Number Offer total usage limit has been reached");

  await PhoneNumberOfferCustomerUsage.updateOne(
    { offerId, customerId: toObjectId(data.customerId, "customer ID") },
    { $setOnInsert: { usedCount: 0 } },
    { upsert: true, session },
  );
  const customerFilter: Record<string, unknown> = {
    offerId,
    customerId: toObjectId(data.customerId, "customer ID"),
  };
  if (best.offer.perCustomerLimit != null) customerFilter.usedCount = { $lt: best.offer.perCustomerLimit };
  const claimedCustomerUsage = await PhoneNumberOfferCustomerUsage.findOneAndUpdate(
    customerFilter,
    { $inc: { usedCount: 1 }, $set: { lastOrderId: data.orderReference, lastUsedAt: new Date() } },
    { new: true, session },
  );
  if (!claimedCustomerUsage) throw new Error("You have reached this Phone Number Offer's per-customer usage limit");

  const [redemption] = await PhoneNumberOfferRedemption.create([{
    offerId,
    customerId: toObjectId(data.customerId, "customer ID"),
    orderId: data.orderId,
    orderReference: data.orderReference,
    discountPercent: best.discountPercent,
    eligibleSubtotal: best.eligibleSubtotal,
    discount: best.discountAmount,
  }], { session });
  return redemption;
};

export const releasePhoneNumberOfferReservationForFailedOrder = async (
  session: mongoose.ClientSession,
  order: { _id: mongoose.Types.ObjectId; customerId?: mongoose.Types.ObjectId | null; phoneNumberOffer?: { offerId?: mongoose.Types.ObjectId } | null },
) => {
  const offerId = order.phoneNumberOffer?.offerId;
  if (!offerId || !order.customerId) return;
  const redemption = await PhoneNumberOfferRedemption.findOne({ offerId, customerId: order.customerId, orderId: order._id }).session(session);
  if (!redemption) return;
  const offer = await PhoneNumberOffer.findOneAndUpdate({ _id: offerId, usedCount: { $gt: 0 } }, { $inc: { usedCount: -1 } }, { new: true, session });
  if (!offer) throw new Error("Cannot release Phone Number Offer usage: offer counter needs reconciliation");
  const usage = await PhoneNumberOfferCustomerUsage.findOneAndUpdate(
    { offerId, customerId: order.customerId, usedCount: { $gt: 0 } },
    { $inc: { usedCount: -1 } },
    { new: true, session },
  );
  if (!usage) throw new Error("Cannot release Phone Number Offer usage: customer counter needs reconciliation");
  await PhoneNumberOfferRedemption.deleteOne({ _id: redemption._id }).session(session);
  await PhoneNumberOfferDeviceUsage.deleteOne({
    offerId,
    orderId: order._id,
  }).session(session);
};

export const listAdminPhoneNumberOffers = async () => {
  const offers = await PhoneNumberOffer.find({}).sort({ createdAt: -1 }).lean();
  return Promise.all(offers.map(async (offer) => {
    const [redemptionCount, customerUsageCount] = await Promise.all([
      PhoneNumberOfferRedemption.countDocuments({ offerId: offer._id }),
      PhoneNumberOfferCustomerUsage.countDocuments({ offerId: offer._id, usedCount: { $gt: 0 } }),
    ]);
    return {
      ...offer,
      deviceRedemptionRestriction: offer.deviceRedemptionRestriction === true,
      redemptionCount,
      customerUsageCount,
    };
  }));
};
export const getAdminPhoneNumberOffer = async (id: string) => {
  const offer = await PhoneNumberOffer.findById(toObjectId(id, "offer ID")).lean();
  if (!offer) throw new Error("Phone Number Offer not found");
  const [redemptionCount, customerUsageCount] = await Promise.all([
    PhoneNumberOfferRedemption.countDocuments({ offerId: offer._id }),
    PhoneNumberOfferCustomerUsage.countDocuments({ offerId: offer._id, usedCount: { $gt: 0 } }),
  ]);
  return {
    ...offer,
    deviceRedemptionRestriction: offer.deviceRedemptionRestriction === true,
    redemptionCount,
    customerUsageCount,
  };
};
export const createAdminPhoneNumberOffer = async (input: PhoneNumberOfferAdminInput, adminId: string) => {
  const payload = normalizeAdminInput(input);
  await validateTargetConfiguration(payload);
  const offer = await PhoneNumberOffer.create({ ...payload, createdBy: toObjectId(adminId, "admin ID") });
  return getAdminPhoneNumberOffer(offer._id.toString());
};
export const updateAdminPhoneNumberOffer = async (id: string, input: PhoneNumberOfferAdminInput, adminId: string) => {
  const offerId = toObjectId(id, "offer ID");
  const existing = await PhoneNumberOffer.findById(offerId);
  if (!existing) throw new Error("Phone Number Offer not found");
  const payload = normalizeAdminInput(input);
  if (input.active === undefined) payload.active = existing.active;
  if (input.deviceRedemptionRestriction === undefined) {
    payload.deviceRedemptionRestriction = existing.deviceRedemptionRestriction === true;
  }
  await validateTargetConfiguration(payload);
  // Usage counters and offer identity are never accepted from the Admin payload.
  Object.assign(existing, payload, { updatedBy: toObjectId(adminId, "admin ID") });
  await existing.save();
  return getAdminPhoneNumberOffer(id);
};
export const toggleAdminPhoneNumberOffer = async (id: string, active: boolean) => {
  const offer = await PhoneNumberOffer.findById(toObjectId(id, "offer ID"));
  if (!offer) throw new Error("Phone Number Offer not found");
  if (active) await validateTargetConfiguration({ ...offer.toObject(), active: true, outletId: offer.outletId ?? null } as ReturnType<typeof normalizeAdminInput>);
  offer.active = active;
  await offer.save();
  return getAdminPhoneNumberOffer(id);
};
