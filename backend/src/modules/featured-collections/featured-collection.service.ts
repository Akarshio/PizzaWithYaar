import mongoose from "mongoose";
import FeaturedCollectionModel from "./featured-collection.model.js";
import CollectionPromotionModel, {
  type CollectionPromotionRecord,
} from "./collection-promotion.model.js";
import FeaturedCollectionSettingsModel from "./featured-collection-settings.model.js";
import type {
  CollectionPromotionInput,
  CollectionPublicPromotion,
  FeaturedCollectionHomeResponse,
  FeaturedCollectionMembership,
  FeaturedCollectionPublic,
  FeaturedCollectionProductPreview,
  CollectionContext,
  CollectionPricingLine,
} from "./featured-collection.types.js";
import { COLLECTION_PROMOTION_TYPES } from "./featured-collection.types.js";
import {
  calculateCollectionPromotion,
  getPromotionVariantScope,
  promotionVariantScopesOverlap,
  roundMoney,
} from "./collection-promotion.engine.js";
import { resolveConfiguredCollectionRewards } from "./collection-promotion.service.js";
import {
  assertFeaturedCollectionAssetExists,
  buildFeaturedCollectionAssetKey,
  createFeaturedCollectionUploadUrl,
  publicUrlForFeaturedCollectionKey,
} from "./featured-collection.storage.js";
import { MenuItem } from "../menu/menu.model.js";
import { AddOn } from "../menu/addon.model.js";
import {
  isPromotionScheduleActive,
  isValidPromotionSchedule,
  normalizePromotionSchedule,
} from "./featured-collection.schedule.js";

const toObjectId = (value: string | mongoose.Types.ObjectId) => {
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (!mongoose.isValidObjectId(value)) throw new Error("Invalid outlet ID");
  return new mongoose.Types.ObjectId(value);
};

const normalizeId = (value: string) =>
  value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");

const ordinal = (value: number) => {
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;
  switch (value % 10) {
    case 1: return `${value}st`;
    case 2: return `${value}nd`;
    case 3: return `${value}rd`;
    default: return `${value}th`;
  }
};

const parseOptionalDate = (value: string | undefined, fieldName: string) => {
  if (!value?.trim()) return undefined;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`${fieldName} must be a valid date`);
  }
  return date.toISOString();
};

const promotionIsLive = (promotion: CollectionPromotionRecord, now = Date.now()) => {
  if (!promotion.enabled) return false;

  const starts = promotion.startsAt ? new Date(promotion.startsAt).getTime() : null;
  const ends = promotion.endsAt ? new Date(promotion.endsAt).getTime() : null;

  // Never expose a promotion with malformed or contradictory date bounds.
  if (promotion.startsAt && !Number.isFinite(starts)) return false;
  if (promotion.endsAt && !Number.isFinite(ends)) return false;
  if (starts !== null && ends !== null && starts > ends) return false;
  if (starts !== null && now < starts) return false;
  if (ends !== null && now > ends) return false;

  const schedule = promotion.config?.schedule;
  if (schedule !== undefined) {
    if (!isValidPromotionSchedule(schedule)) return false;
    if (!isPromotionScheduleActive(schedule, new Date(now))) return false;
  }

  return true;
};

const promotionLabel = (promotion: CollectionPromotionRecord) => {
  const config = promotion.config ?? {};
  const value = Number(config.discountValue ?? 0);
  switch (promotion.type) {
    case "percentage":
      return `${value}% OFF`;
    case "flat":
      return `₹${Math.round(value)} OFF`;
    case "bogo":
      return "Buy 1 Get 1 Free";
    case "buy_x_get_y_free":
      return `Buy ${Number(config.buyQuantity ?? 1)} Get ${Number(config.getQuantity ?? 1)} Free`;
    case "buy_x_get_y_discount":
      return `Buy ${Number(config.buyQuantity ?? 1)} Get ${Number(config.getQuantity ?? 1)} at ${Number(config.getDiscountPercentage ?? 0)}% OFF`;
    case "second_item_percentage":
      return `2nd item ${value}% OFF`;
    case "nth_item_free":
      return `Every ${ordinal(Number(config.nth ?? 2))} item FREE`;
    case "nth_item_percentage":
      return `Every ${ordinal(Number(config.nth ?? 2))} item ${value}% OFF`;
    case "fixed_combo_price":
      return `Exact combo · ${Number(config.bundleQuantity ?? 2)} for ₹${Math.round(Number(config.fixedPrice ?? 0))}`;
    case "mix_match_fixed_price":
      return `Mix & match · ${Number(config.bundleQuantity ?? 2)} for ₹${Math.round(Number(config.fixedPrice ?? 0))}`;
    case "any_x_fixed_price":
      return `Any ${Number(config.bundleQuantity ?? 2)} for ₹${Math.round(Number(config.fixedPrice ?? 0))}`;
    case "free_addon":
      return "Free add-on";
    case "discounted_addon":
      return `Add-on ${Number(config.addonDiscountPercentage ?? value)}% OFF`;
    case "spend_threshold_free_item":
      return `Spend ₹${Math.round(Number(config.thresholdAmount ?? 0))} → Free item`;
    case "spend_threshold_flat":
      return `Spend ₹${Math.round(Number(config.thresholdAmount ?? 0))} → ₹${Math.round(value)} OFF`;
    case "spend_threshold_percentage":
      return `Spend ₹${Math.round(Number(config.thresholdAmount ?? 0))} → ${value}% OFF`;
    case "tiered_percentage":
      return "Tiered percentage offer";
    case "tiered_flat":
      return "Tiered flat offer";
    case "quantity_percentage":
      return `Buy ${Number(config.minQuantity ?? 2)}+ → ${value}% OFF`;
    case "quantity_flat":
      return `Buy ${Number(config.minQuantity ?? 2)}+ → ₹${Math.round(value)} OFF`;
    default:
      return promotion.name;
  }
};

const toPublicPromotion = (
  promotion: CollectionPromotionRecord | null,
): CollectionPublicPromotion | null => {
  if (!promotion || !promotionIsLive(promotion)) return null;
  return {
    id: promotion.id,
    name: promotion.name,
    type: promotion.type,
    enabled: promotion.enabled,
    startsAt: promotion.startsAt,
    endsAt: promotion.endsAt,
    config: promotion.config ?? {},
    label: promotionLabel(promotion),
  };
};

const toProductPreview = (
  item: any,
  promotion: CollectionPublicPromotion | null,
): FeaturedCollectionProductPreview => {
  const variantScope = promotion
    ? getPromotionVariantScope(
        [String(item._id)],
        promotion.config ?? {},
      ).find((entry) => entry.itemId === String(item._id))
    : undefined;

  const variants = (item.variants ?? [])
    .filter((variant: any) => {
      if (variant?.active === false) return false;
      if (variantScope?.variants === null || variantScope === undefined) return true;
      return variantScope.variants.includes(
        String(variant?.name ?? "").trim().toLowerCase(),
      );
    })
    .map((variant: any) => {
      const originalPrice = Number(variant.price ?? 0);
      let discountedPrice: number | null = null;

      if (promotion?.type === "percentage") {
        const selectorApplies =
          variantScope?.variants === null ||
          variantScope?.variants?.includes(
            String(variant.name).trim().toLowerCase(),
          );
        if (selectorApplies) {
          discountedPrice = Math.max(
            0,
            Math.round(
              (originalPrice *
                (1 - Number(promotion.config.discountValue ?? 0) / 100)) *
                100,
            ) / 100,
          );
        }
      }

      return {
        name: variant.name,
        price: originalPrice,
        originalPrice,
        discountedPrice,
      };
    });

  return {
    _id: String(item._id),
    name: item.name,
    category: item.category,
    description: item.description,
    imageUrl: item.imageUrl,
    variants,
    // Keep the existing embedded item configuration source, but never expose
    // disabled add-ons through the Featured Collection payload.
    addOns: Array.isArray(item.addOns)
      ? item.addOns.filter((addon: any) => addon?.active !== false)
      : [],
    active: item.active,
  };
};

const getPromotionForCollection = async (
  collectionId: string,
): Promise<CollectionPromotionRecord | null> =>
  (await CollectionPromotionModel.findOne({ collectionId }).lean()) as CollectionPromotionRecord | null;

const ensureSettings = async () => {
  let settings = await FeaturedCollectionSettingsModel.findOne({ key: "default" });
  if (!settings) {
    settings = await FeaturedCollectionSettingsModel.create({
      key: "default",
      enabled: true,
      title: "Featured this week",
      subtitle: "Curated offers picked for you",
      homeLimit: 4,
    });
  }
  return settings;
};

const validateProductIds = async (
  outletId: string,
  productIds: string[],
) => {
  const objectIds = productIds.map(toObjectId);
  const items = await MenuItem.find({
    outletId: toObjectId(outletId),
    _id: { $in: objectIds },
    active: true,
  }).select("_id").lean();

  if (items.length !== objectIds.length) {
    throw new Error("Every selected collection item must belong to the selected outlet and be active");
  }

  return objectIds;
};

const assertNoActiveProductOverlap = async (
  outletId: string,
  productIds: string[],
  promotionConfig: CollectionPromotionInput["config"] = {},
  exceptCollectionId?: string,
) => {
  if (productIds.length === 0) return;

  const otherCollections = await FeaturedCollectionModel.find({
    outletId: toObjectId(outletId),
    active: true,
    id: exceptCollectionId ? { $ne: exceptCollectionId } : { $exists: true },
    productIds: { $in: productIds.map(toObjectId) },
  })
    .select("id name productIds")
    .lean();

  if (otherCollections.length === 0) return;

  const nextScope = getPromotionVariantScope(productIds, promotionConfig ?? {});

  for (const otherCollection of otherCollections) {
    const otherPromotion = await getPromotionForCollection(otherCollection.id);
    const otherScope = getPromotionVariantScope(
      (otherCollection.productIds as unknown[]).map(String),
      otherPromotion?.config ?? {},
    );

    if (!promotionVariantScopesOverlap(nextScope, otherScope)) continue;

    throw new Error(
      `A product variant cannot belong to two active Featured Collections at the same outlet. Overlap found with: ${otherCollection.name}`,
    );
  }
};

const validatePromotionConfig = (
  type: CollectionPromotionInput["type"],
  config: CollectionPromotionInput["config"] = {},
) => {
  const numberValue = (key: string) => Number((config as Record<string, unknown>)[key] ?? 0);
  const positiveInteger = (key: string, fallback = 1) => {
    if (!(key in (config as Record<string, unknown>))) return fallback;
    const value = numberValue(key);
    const normalized = Number.isFinite(value) ? Math.floor(value) : 0;
    if (normalized < 1) throw new Error(`${key} must be at least 1`);
    return normalized;
  };
  const percentValue = (key = "discountValue") => {
    const value = numberValue(key);
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw new Error(`${key} must be between 0 and 100`);
    }
  };

  const schedule = (config as any).schedule;
  if (schedule !== undefined) {
    if (!schedule || typeof schedule !== "object") throw new Error("schedule must be an object");
    if (typeof schedule.timezone !== "string" || !schedule.timezone.trim()) {
      throw new Error("schedule.timezone is required");
    }
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: schedule.timezone });
    } catch {
      throw new Error("schedule.timezone must be a valid IANA timezone");
    }
    if (!Array.isArray(schedule.daysOfWeek) || schedule.daysOfWeek.length === 0) {
      throw new Error("schedule.daysOfWeek must contain at least one day");
    }
    if (schedule.daysOfWeek.some((day: unknown) => !Number.isInteger(Number(day)) || Number(day) < 0 || Number(day) > 6)) {
      throw new Error("schedule.daysOfWeek must contain weekday numbers from 0 to 6");
    }
    if (!Array.isArray(schedule.timeWindows) || schedule.timeWindows.length === 0) {
      throw new Error("schedule.timeWindows must contain at least one time window");
    }
    const validTime = (value: unknown) => typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
    for (const window of schedule.timeWindows) {
      if (!window || !validTime(window.start) || !validTime(window.end)) {
        throw new Error("schedule.timeWindows must use HH:mm start/end values");
      }
      if (window.start === window.end) {
        throw new Error("schedule.timeWindows cannot have identical start and end times");
      }
    }
  }

  const rewardSelection = (config as any).rewardSelection;
  if (rewardSelection !== undefined) {
    const allowedModes = new Set(["cheapest", "most_expensive", "same_product", "specific_product", "specific_variant"]);
    if (!rewardSelection || !allowedModes.has(String(rewardSelection.mode))) {
      throw new Error("rewardSelection.mode is invalid");
    }
    if (["specific_product", "specific_variant"].includes(String(rewardSelection.mode)) && !String(rewardSelection.itemId ?? "").trim()) {
      throw new Error(`rewardSelection.itemId is required for ${rewardSelection.mode}`);
    }
    if (String(rewardSelection.mode) === "specific_variant") {
      const variants = Array.isArray(rewardSelection.variants)
        ? rewardSelection.variants.filter(Boolean).map((value: unknown) => String(value).trim())
        : [];
      const legacyVariant = String(rewardSelection.variant ?? "").trim();
      if (variants.length === 0 && !legacyVariant) {
        throw new Error("rewardSelection.variants is required for specific_variant");
      }
    }
  }

  const eligibility = config.eligibility;
  if (eligibility !== undefined) {
    const audiences = new Set(["everyone", "new_users", "existing_users", "returning_users"]);
    if (!eligibility || typeof eligibility !== "object" || !audiences.has(String(eligibility.audience ?? "everyone"))) {
      throw new Error("eligibility.audience is invalid");
    }
    for (const key of ["minimumOrderCount", "maximumOrderCount"] as const) {
      const value = eligibility[key];
      if (value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 0)) {
        throw new Error(`eligibility.${key} must be a non-negative number`);
      }
    }
    if (eligibility.minimumOrderCount != null && eligibility.maximumOrderCount != null && Number(eligibility.minimumOrderCount) > Number(eligibility.maximumOrderCount)) {
      throw new Error("eligibility.minimumOrderCount cannot exceed eligibility.maximumOrderCount");
    }
  }

  const limits = config.limits;
  if (limits !== undefined) {
    if (!limits || typeof limits !== "object") throw new Error("limits must be an object");
    for (const key of ["perCustomer", "daily", "campaign"] as const) {
      const value = limits[key];
      if (value !== undefined && (!Number.isFinite(Number(value)) || Number(value) < 1)) {
        throw new Error(`limits.${key} must be at least 1`);
      }
    }
  }

  const stacking = config.stacking;
  if (stacking !== undefined && (!stacking || typeof stacking !== "object")) {
    throw new Error("stacking must be an object");
  }
  if (config.priority !== undefined && (!Number.isFinite(Number(config.priority)) || Number(config.priority) < 0)) {
    throw new Error("priority must be a non-negative number");
  }

  switch (type) {
    case "percentage":
    case "second_item_percentage":
    case "nth_item_percentage":
    case "spend_threshold_percentage":
    case "quantity_percentage":
      percentValue();
      if (type === "spend_threshold_percentage" && numberValue("thresholdAmount") <= 0) {
        throw new Error("thresholdAmount must be greater than 0");
      }
      if (type === "quantity_percentage") positiveInteger("minQuantity");
      if (type === "nth_item_percentage") {
        if (positiveInteger("nth", 2) < 2) throw new Error("nth must be at least 2");
      }
      break;

    case "flat":
    case "quantity_flat":
    case "spend_threshold_flat":
      if (numberValue("discountValue") <= 0) throw new Error("discountValue must be greater than 0");
      if (type === "quantity_flat") positiveInteger("minQuantity");
      if (type === "spend_threshold_flat" && numberValue("thresholdAmount") <= 0) {
        throw new Error("thresholdAmount must be greater than 0");
      }
      break;

    case "buy_x_get_y_free":
    case "buy_x_get_y_discount":
      positiveInteger("buyQuantity");
      positiveInteger("getQuantity");
      if (type === "buy_x_get_y_discount") percentValue("getDiscountPercentage");
      break;

    case "bogo":
      break;

    case "nth_item_free":
      if (positiveInteger("nth", 2) < 2) throw new Error("nth must be at least 2");
      break;

    case "fixed_combo_price":
    case "mix_match_fixed_price":
    case "any_x_fixed_price":
      positiveInteger("bundleQuantity");
      if (numberValue("fixedPrice") < 0) throw new Error("fixedPrice cannot be negative");
      break;

    case "free_addon": {
      const addonIds = Array.isArray(config?.addonIds) ? config.addonIds : [];
      if (addonIds.length === 0) throw new Error("Select at least one add-on for this promotion");
      break;
    }

    case "discounted_addon": {
      const addonIds = Array.isArray(config?.addonIds) ? config.addonIds : [];
      if (addonIds.length === 0) throw new Error("Select at least one add-on for this promotion");
      percentValue("addonDiscountPercentage");
      break;
    }

    case "spend_threshold_free_item":
      if (numberValue("thresholdAmount") <= 0) throw new Error("thresholdAmount must be greater than 0");
      if (!String(config?.rewardItemId ?? "").trim()) throw new Error("rewardItemId is required for a free-item promotion");
      positiveInteger("rewardQuantity");
      break;

    case "tiered_percentage":
    case "tiered_flat": {
      const tiers = Array.isArray(config?.tiers) ? config.tiers : [];
      if (tiers.length === 0) throw new Error("Add at least one promotion tier");
      for (const tier of tiers) {
        if (Number(tier?.threshold) < 0) throw new Error("Tier threshold cannot be negative");
        const tierType = tier?.discountType ?? (type === "tiered_percentage" ? "percentage" : "flat");
        if (tierType === "percentage") {
          const value = Number(tier?.discountValue ?? 0);
          if (!Number.isFinite(value) || value < 0 || value > 100) throw new Error("Tier percentage must be between 0 and 100");
        } else if (Number(tier?.discountValue ?? 0) < 0) {
          throw new Error("Tier flat discount cannot be negative");
        }
        if (tier?.freeItemId && Number(tier?.freeQuantity ?? 1) < 1) {
          throw new Error("Tier free quantity must be at least 1");
        }
      }
      break;
    }
  }
};

const normalizePromotion = (input: CollectionPromotionInput) => {
  if (!input.name?.trim()) throw new Error("Collection promotion name is required");
  if (!(COLLECTION_PROMOTION_TYPES as readonly string[]).includes(input.type)) {
    throw new Error("Invalid collection promotion type");
  }

  const startsAt = parseOptionalDate(input.startsAt, "startsAt");
  const endsAt = parseOptionalDate(input.endsAt, "endsAt");
  if (startsAt && endsAt && new Date(startsAt).getTime() > new Date(endsAt).getTime()) {
    throw new Error("startsAt must be before endsAt");
  }

  const config = { ...(input.config ?? {}) } as NonNullable<CollectionPromotionInput["config"]>;
  validatePromotionConfig(input.type, config);

  if (config.schedule !== undefined) {
    config.schedule = normalizePromotionSchedule(config.schedule);
    if (!startsAt || !endsAt) {
      throw new Error("A recurring promotion schedule requires both startsAt and endsAt");
    }
  }

  return {
    name: input.name.trim(),
    type: input.type,
    enabled: input.enabled !== false,
    startsAt,
    endsAt,
    config,
  };
};

const validatePromotionRewardItems = async (
  outletId: string,
  promotion: ReturnType<typeof normalizePromotion>,
) => {
  const rewardIds = new Set<string>();
  if (promotion.config.rewardItemId) rewardIds.add(String(promotion.config.rewardItemId));
  for (const tier of Array.isArray(promotion.config.tiers) ? promotion.config.tiers : []) {
    if (tier?.freeItemId) rewardIds.add(String(tier.freeItemId));
  }

  if (rewardIds.size === 0) return;

  const validItems = await MenuItem.find({
    outletId: toObjectId(outletId),
    _id: { $in: Array.from(rewardIds).map(toObjectId) },
    active: true,
  }).select("_id variants.name").lean();

  const itemMap = new Map(validItems.map((item) => [String(item._id), item]));
  for (const rewardId of rewardIds) {
    if (!itemMap.has(rewardId)) {
      throw new Error("Every configured free-item reward must belong to the selected outlet and be active");
    }
  }

  if (promotion.config.rewardItemId && promotion.config.rewardVariant) {
    const rewardItem = itemMap.get(String(promotion.config.rewardItemId));
    const variants = new Set((rewardItem?.variants ?? []).filter((variant: any) => variant?.active !== false).map((variant: any) => String(variant.name).trim().toLowerCase()));
    if (!variants.has(String(promotion.config.rewardVariant).trim().toLowerCase())) {
      throw new Error("rewardVariant must match an active variant of rewardItemId");
    }
  }

  for (const tier of Array.isArray(promotion.config.tiers) ? promotion.config.tiers : []) {
    if (!tier?.freeItemId || !tier.rewardVariant) continue;
    const rewardItem = itemMap.get(String(tier.freeItemId));
    const variants = new Set((rewardItem?.variants ?? []).filter((variant: any) => variant?.active !== false).map((variant: any) => String(variant.name).trim().toLowerCase()));
    if (!variants.has(String(tier.rewardVariant).trim().toLowerCase())) {
      throw new Error("Tier rewardVariant must match an active variant of its free item");
    }
  }
};

const validatePromotionSelectors = async (
  outletId: string,
  collectionProductIds: string[],
  promotion: ReturnType<typeof normalizePromotion>,
) => {
  const config = promotion.config;
  const itemSelectors: Array<{ label: string; selectors: any[]; mustBelongToCollection: boolean }> = [
    { label: "eligibleItems", selectors: Array.isArray(config.eligibleItems) ? config.eligibleItems : [], mustBelongToCollection: true },
    { label: "buyItems", selectors: Array.isArray(config.buyItems) ? config.buyItems : [], mustBelongToCollection: true },
    { label: "getItems", selectors: Array.isArray(config.getItems) ? config.getItems : [], mustBelongToCollection: false },
    { label: "bundleItems", selectors: Array.isArray(config.bundleItems) ? config.bundleItems : [], mustBelongToCollection: true },
  ];

  const selectorIds = new Set<string>();
  const collectionSet = new Set(collectionProductIds.map(String));
  for (const group of itemSelectors) {
    for (const selector of group.selectors) {
      const itemId = String(selector?.itemId ?? "");
      if (!mongoose.isValidObjectId(itemId)) {
        throw new Error(`${group.label} contains an invalid product ID`);
      }
      if (group.mustBelongToCollection && !collectionSet.has(itemId)) {
        throw new Error(`${group.label} product must belong to this Featured Collection`);
      }
      selectorIds.add(itemId);
    }
  }

  if (config.addonTarget?.itemId) {
    const targetId = String(config.addonTarget.itemId);
    if (!mongoose.isValidObjectId(targetId)) throw new Error("addonTarget contains an invalid product ID");
    if (!collectionSet.has(targetId)) {
      throw new Error("addonTarget product must belong to this Featured Collection");
    }
    selectorIds.add(targetId);
  }

  if (config.rewardSelection?.itemId) {
    const rewardSelectionId = String(config.rewardSelection.itemId);
    if (!mongoose.isValidObjectId(rewardSelectionId)) {
      throw new Error("rewardSelection.itemId must be a valid product ID");
    }
    if (
      ["specific_product", "specific_variant"].includes(String(config.rewardSelection.mode)) &&
      !collectionSet.has(rewardSelectionId)
    ) {
      throw new Error("rewardSelection product must belong to this Featured Collection");
    }
    selectorIds.add(rewardSelectionId);
  }

  if (selectorIds.size > 0) {
    const items = await MenuItem.find({
      outletId: toObjectId(outletId),
      _id: { $in: Array.from(selectorIds).map(toObjectId) },
      active: true,
    }).select("_id variants.name").lean();
    const itemMap = new Map(items.map((item) => [String(item._id), item]));
    for (const id of selectorIds) {
      if (!itemMap.has(id)) {
        throw new Error(`Promotion selector product ${id} must belong to the selected outlet and be active`);
      }
    }

    for (const group of itemSelectors) {
      for (const selector of group.selectors) {
        const item = itemMap.get(String(selector.itemId));
        const variants = Array.isArray(selector.variants) ? selector.variants.filter(Boolean).map((value: unknown) => String(value).trim().toLowerCase()) : [];
        if (variants.length === 0) continue;
        const activeVariantNames = new Set((item?.variants ?? []).filter((variant: any) => variant?.active !== false).map((variant: any) => String(variant.name).trim().toLowerCase()));
        for (const variant of variants) {
          if (!activeVariantNames.has(variant)) {
            throw new Error(`${group.label} contains an invalid variant \"${variant}\" for product ${selector.itemId}`);
          }
        }
      }
    }

    if (config.addonTarget?.itemId && Array.isArray(config.addonTarget.variants) && config.addonTarget.variants.length) {
      const item = itemMap.get(String(config.addonTarget.itemId));
      const activeVariantNames = new Set((item?.variants ?? []).filter((variant: any) => variant?.active !== false).map((variant: any) => String(variant.name).trim().toLowerCase()));
      for (const variant of config.addonTarget.variants) {
        if (!activeVariantNames.has(String(variant).trim().toLowerCase())) {
          throw new Error(`addonTarget contains an invalid variant \"${String(variant)}\" for product ${config.addonTarget.itemId}`);
        }
      }
    }

    if (config.rewardSelection?.itemId) {
      const item = itemMap.get(String(config.rewardSelection.itemId));
      const activeVariantNames = new Set((item?.variants ?? []).filter((variant: any) => variant?.active !== false).map((variant: any) => String(variant.name).trim().toLowerCase()));
      const configuredVariants = [
        ...(Array.isArray((config.rewardSelection as any).variants)
          ? (config.rewardSelection as any).variants
          : []),
        ...((config.rewardSelection as any).variant
          ? [(config.rewardSelection as any).variant]
          : []),
      ];
      for (const variant of configuredVariants) {
        if (!activeVariantNames.has(String(variant).trim().toLowerCase())) {
          throw new Error(`rewardSelection contains an invalid variant \"${String(variant)}\" for product ${config.rewardSelection.itemId}`);
        }
      }
    }
  }

  if (promotion.type === "fixed_combo_price") {
    const slots = Array.isArray(config.bundleItems) ? config.bundleItems.filter((selector: any) => selector?.itemId) : [];
    if (slots.length !== Math.max(1, Math.floor(Number(config.bundleQuantity ?? 0)))) {
      throw new Error("fixed_combo_price requires exactly one configured bundle selector per combo slot");
    }
  }

  if (promotion.type === "buy_x_get_y_free" || promotion.type === "buy_x_get_y_discount") {
    if (!Array.isArray(config.buyItems) || config.buyItems.length === 0) {
      throw new Error("Buy/Get promotion requires at least one Buy selector");
    }
    if (!Array.isArray(config.getItems) || config.getItems.length === 0) {
      throw new Error("Buy/Get promotion requires at least one Get selector");
    }
  }

  if (promotion.type === "free_addon" || promotion.type === "discounted_addon") {
    const addonIds = Array.isArray(config.addonIds) ? config.addonIds.map(String) : [];
    for (const addonId of addonIds) {
      if (!mongoose.isValidObjectId(addonId)) {
        throw new Error(`Invalid promotion add-on ID: ${addonId}`);
      }
    }
    const addons = addonIds.length
      ? await AddOn.find({ outletId: toObjectId(outletId), _id: { $in: addonIds.map((id) => toObjectId(id)) }, active: true }).select("_id").lean()
      : [];
    const validAddons = new Set(addons.map((addon) => String(addon._id)));
    for (const addonId of addonIds) {
      if (!validAddons.has(addonId)) {
        throw new Error("Every configured promotion add-on must belong to the selected outlet and be active");
      }
    }
  }

  const maxApplications = Number(config.maxApplicationsPerOrder);
  if (Number.isFinite(maxApplications) && maxApplications < 1) {
    throw new Error("maxApplicationsPerOrder must be at least 1");
  }
  const maxDiscount = Number(config.maxDiscountAmount);
  if (Number.isFinite(maxDiscount) && maxDiscount < 0) {
    throw new Error("maxDiscountAmount cannot be negative");
  }
  const addonMax = Number(config.addonMaxQuantity);
  if (Number.isFinite(addonMax) && addonMax < 1) {
    throw new Error("addonMaxQuantity must be at least 1");
  }
};

const choosePreviewRewardVariant = (menuItem: any, requestedVariant?: string) => {
  const variants = Array.isArray(menuItem?.variants)
    ? menuItem.variants.filter((variant: any) => variant?.active !== false && Number(variant?.price) >= 0)
    : [];
  if (variants.length === 0) {
    throw new Error(`Preview reward item "${menuItem?.name ?? "Unknown"}" has no active variants`);
  }
  if (requestedVariant?.trim()) {
    const match = variants.find(
      (variant: any) => String(variant.name).trim().toLowerCase() === requestedVariant.trim().toLowerCase(),
    );
    if (!match) throw new Error(`Preview reward item "${menuItem.name}" does not have variant "${requestedVariant}"`);
    return match;
  }
  return [...variants].sort((a: any, b: any) => Number(a.price) - Number(b.price))[0];
};

const previewMaxDiscount = (config: Record<string, unknown>) => {
  const value = Number(config.maxDiscountAmount);
  return Number.isFinite(value) && value >= 0 ? value : Number.POSITIVE_INFINITY;
};

export const previewFeaturedCollectionPromotion = async (input: {
  outletId: string;
  promotion: CollectionPromotionInput;
  items: Array<{ itemId: string; variant: string; quantity: number }>;
}) => {
  const outletId = input.outletId?.trim();
  if (!outletId) throw new Error("Outlet is required");
  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error("At least one preview item is required");
  }

  const promotion = normalizePromotion(input.promotion);
  const objectIds = input.items.map((item) => toObjectId(String(item.itemId)));
  const menuItems = await MenuItem.find({
    outletId: toObjectId(outletId),
    _id: { $in: objectIds },
    active: true,
  }).lean();
  const itemMap = new Map(menuItems.map((item) => [String(item._id), item]));

  const lines: CollectionPricingLine[] = input.items.map((inputItem, index) => {
    if (!Number.isInteger(inputItem.quantity) || inputItem.quantity < 1) {
      throw new Error(`Invalid quantity for preview item ${index + 1}`);
    }
    const item = itemMap.get(String(inputItem.itemId));
    if (!item) throw new Error(`Preview product ${inputItem.itemId} is not active in the selected outlet`);
    const variant = (item.variants ?? []).find(
      (candidate: any) => String(candidate.name).trim().toLowerCase() === String(inputItem.variant).trim().toLowerCase(),
    );
    if (!variant) throw new Error(`Variant "${inputItem.variant}" is not active for preview product "${item.name}"`);
    const quantity = Math.floor(inputItem.quantity);
    const unitPrice = Number(variant.price);
    return {
      sourceKey: String(index),
      itemId: String(item._id),
      name: String(item.name),
      category: String(item.category ?? ""),
      variant: String(variant.name),
      quantity,
      unitPrice,
      itemTotal: roundMoney(unitPrice * quantity),
    } satisfies CollectionPricingLine;
  });

  const calculation = calculateCollectionPromotion(
    promotion.type,
    promotion.config ?? {},
    lines,
  );

  const baseSubtotal = roundMoney(lines.reduce((sum, line) => sum + line.itemTotal, 0));
  let discount = roundMoney(calculation.discount);
  let generatedRewardGross = 0;
  const rewardUnits = [...(calculation.rewardUnits ?? [])];
  const maxDiscount = previewMaxDiscount(promotion.config as Record<string, unknown>);

  if (calculation.configuredRewardSelectors?.length && Number(calculation.configuredRewardQuantity ?? 0) > 0) {
    const rewards = await resolveConfiguredCollectionRewards({
      outletId,
      selectors: calculation.configuredRewardSelectors,
      quantity: Number(calculation.configuredRewardQuantity),
    });
    const percent = Math.max(0, Math.min(100, Number(calculation.rewardDiscountPercentage ?? 100)));
    let remainingCap = Math.max(0, maxDiscount - discount);

    for (const reward of rewards) {
      const existingQuantity = Math.min(
        reward.quantity,
        lines
          .filter(
            (line) =>
              String(line.itemId) === String(reward.itemId) &&
              String(line.variant ?? "").trim().toLowerCase() === reward.variant.trim().toLowerCase(),
          )
          .reduce((sum, line) => sum + Math.max(0, Math.floor(Number(line.quantity) || 0)), 0),
      );
      const generatedQuantity = Math.max(0, reward.quantity - existingQuantity);
      generatedRewardGross = roundMoney(
        generatedRewardGross + reward.unitPrice * generatedQuantity,
      );

      rewardUnits.push({
        itemId: reward.itemId,
        variant: reward.variant,
        quantity: reward.quantity,
        unitPrice: reward.unitPrice,
      });

      const gross = roundMoney(reward.unitPrice * reward.quantity);
      const desired = roundMoney(gross * (percent / 100));
      const applied = Math.min(desired, remainingCap);
      remainingCap = Math.max(0, remainingCap - applied);
      discount = roundMoney(discount + applied);
    }
  } else if (calculation.freeItemId && calculation.freeQuantity) {
    const rewardItem = await MenuItem.findOne({
      _id: calculation.freeItemId,
      outletId: toObjectId(outletId),
      active: true,
    }).lean();
    if (!rewardItem) throw new Error(`Preview reward item "${calculation.freeItemId}" is not active in the selected outlet`);
    const rewardVariant = choosePreviewRewardVariant(rewardItem, calculation.rewardVariant);
    const quantity = Math.max(1, Math.floor(calculation.freeQuantity));
    const existingQuantity = Math.min(
      quantity,
      lines
        .filter(
          (line) =>
            String(line.itemId) === String(rewardItem._id) &&
            String(line.variant ?? "").trim().toLowerCase() === String(rewardVariant.name).trim().toLowerCase(),
        )
        .reduce((sum, line) => sum + Math.max(0, Math.floor(Number(line.quantity) || 0)), 0),
    );
    generatedRewardGross = roundMoney(
      generatedRewardGross + Number(rewardVariant.price) * Math.max(0, quantity - existingQuantity),
    );
    rewardUnits.push({
      itemId: String(rewardItem._id),
      variant: String(rewardVariant.name),
      quantity,
      unitPrice: Number(rewardVariant.price),
    });

    const gross = roundMoney(Number(rewardVariant.price) * quantity);
    const remainingCap = Math.max(0, maxDiscount - discount);
    discount = roundMoney(discount + Math.min(gross, remainingCap));
  }

  const subtotal = roundMoney(baseSubtotal + generatedRewardGross);
  discount = roundMoney(Math.min(subtotal, maxDiscount, discount));

  return {
    subtotal,
    discount,
    payableSubtotal: roundMoney(Math.max(0, subtotal - discount)),
    label: calculation.label || promotionLabel(promotion as CollectionPromotionRecord),
    rewardUnits,
    freeItemId: calculation.freeItemId,
    freeQuantity: calculation.freeQuantity,
    rewardVariant: calculation.rewardVariant,
  };
};

export const getFeaturedCollectionsHome = async (
  outletId?: string,
  requestedLimit?: number,
): Promise<FeaturedCollectionHomeResponse> => {
  const settings = await ensureSettings();
  const configuredLimitValue = Number(settings.homeLimit ?? 4);
  const configuredLimit = Math.max(
    1,
    Math.min(20, Number.isFinite(configuredLimitValue) ? Math.floor(configuredLimitValue) : 4),
  );

  const requestedValue =
    requestedLimit == null ? Number.NaN : Number(requestedLimit);
  const requested =
    Number.isFinite(requestedValue)
      ? Math.max(1, Math.floor(requestedValue))
      : null;

  const limit =
    requested == null
      ? configuredLimit
      : Math.min(configuredLimit, requested);

  if (!settings.enabled) {
    return {
      enabled: false,
      title: settings.title,
      subtitle: settings.subtitle,
      limit,
      collections: [],
    };
  }

  const collectionFilter = outletId
    ? { outletId: toObjectId(outletId), active: true, showOnHome: true }
    : { active: true, showOnHome: true };

  const collections = await FeaturedCollectionModel.find(collectionFilter)
    .sort({ displayOrder: 1, createdAt: -1 })
    .lean();

  const ids = collections.flatMap((collection) => collection.productIds);
  const items = ids.length
    ? await MenuItem.find(
        outletId
          ? { _id: { $in: ids }, outletId: toObjectId(outletId), active: true }
          : { _id: { $in: ids }, active: true },
      ).lean()
    : [];
  const itemMap = new Map(items.map((item) => [String(item._id), item]));

  const data = await Promise.all(
    collections.map(async (collection) => {
      const promotion = toPublicPromotion(await getPromotionForCollection(collection.id));
      const collectionProductIds = (collection.productIds as unknown[]).map((id: unknown) => String(id));
      const products = collectionProductIds
        .map((id: string) => itemMap.get(id))
        .filter((item): item is (typeof items)[number] => Boolean(item))
        .map((item: (typeof items)[number]) => toProductPreview(item, promotion))
        .filter((item) => item.variants.length > 0);

      return {
        id: collection.id,
        outletId: String(collection.outletId),
        name: collection.name,
        description: collection.description,
        imageUrl: collection.imageAssetKey
          ? publicUrlForFeaturedCollectionKey(collection.imageAssetKey)
          : undefined,
        displayOrder: collection.displayOrder,
        showOnHome: collection.showOnHome,
        active: collection.active,
        promotion,
        products,
      } satisfies FeaturedCollectionPublic;
    }),
  );

  return {
    enabled: true,
    title: settings.title,
    subtitle: settings.subtitle,
    limit,
    collections: data
      .filter((item) => item.products.length > 0 && item.promotion)
      .slice(0, limit),
  };
};

export const getFeaturedCollectionDetail = async (
  id: string,
  outletId: string,
): Promise<FeaturedCollectionPublic> => {
  const collection = await FeaturedCollectionModel.findOne({
    id: normalizeId(id),
    outletId: toObjectId(outletId),
    active: true,
  }).lean();

  if (!collection) throw new Error("Featured Collection not found");

  const items = await MenuItem.find({
    _id: { $in: collection.productIds },
    outletId: toObjectId(outletId),
    active: true,
  }).lean();
  const itemMap = new Map(items.map((item) => [String(item._id), item]));
  const promotion = toPublicPromotion(await getPromotionForCollection(collection.id));
  if (!promotion) {
    throw new Error("Featured Collection promotion is not currently active");
  }

  return {
    id: collection.id,
    outletId: String(collection.outletId),
    name: collection.name,
    description: collection.description,
    imageUrl: collection.imageAssetKey
      ? publicUrlForFeaturedCollectionKey(collection.imageAssetKey)
      : undefined,
    displayOrder: collection.displayOrder,
    showOnHome: collection.showOnHome,
    active: collection.active,
    promotion,
    products: (collection.productIds as unknown[])
      .map((id: unknown) => String(id))
      .map((id: string) => itemMap.get(id))
      .filter((item): item is (typeof items)[number] => Boolean(item))
      .map((item: (typeof items)[number]) => toProductPreview(item, promotion))
      .filter((item) => item.variants.length > 0),
  };
};

export const getFeaturedCollectionMembership = async (
  outletId: string,
): Promise<FeaturedCollectionMembership[]> => {
  const collections = await FeaturedCollectionModel.find({
    outletId: toObjectId(outletId),
    active: true,
  })
    .sort({ displayOrder: 1, createdAt: -1 })
    .lean();

  const result: FeaturedCollectionMembership[] = [];

  for (const collection of collections) {
    const promotion = toPublicPromotion(await getPromotionForCollection(collection.id));
    if (!promotion) continue;

    for (const itemId of collection.productIds) {
      result.push({
        itemId: String(itemId),
        collectionId: collection.id,
        collectionName: collection.name,
        promotion,
      });
    }
  }

  return result;
};

export const getCollectionContextsForItems = async (
  outletId: string,
  itemIds: string[],
): Promise<CollectionContext[]> => {
  const uniqueIds = [...new Set(itemIds.map(String))];
  if (uniqueIds.length === 0) return [];

  const collections = await FeaturedCollectionModel.find({
    outletId: toObjectId(outletId),
    active: true,
    productIds: { $in: uniqueIds.map(toObjectId) },
  })
    .sort({ displayOrder: 1, createdAt: -1 })
    .lean();

  if (collections.length === 0) return [];

  const contexts = await Promise.all(
    collections.map(async (collection) => {
      const promotion = toPublicPromotion(
        await getPromotionForCollection(collection.id),
      );

      if (!promotion) return null;

      const productIds = new Set<string>(
        (collection.productIds as unknown[]).map((id: unknown) => String(id)),
      );
      if (!uniqueIds.some((id) => productIds.has(id))) return null;

      return {
        collectionId: collection.id,
        collectionName: collection.name,
        promotion,
        productIds,
        outletId: collection.outletId,
      };
    }),
  );

  return contexts.filter(
    (context): context is NonNullable<typeof context> => Boolean(context),
  );
};

export const createFeaturedCollection = async (data: {
  id: string;
  outletId: string;
  name: string;
  description?: string;
  displayOrder?: number;
  showOnHome?: boolean;
  active?: boolean;
  productIds: string[];
  promotion?: CollectionPromotionInput;
}) => {
  const id = normalizeId(data.id);
  if (!id) throw new Error("Collection ID is required");
  if (!data.name?.trim()) throw new Error("Collection name is required");
  if (!Array.isArray(data.productIds) || data.productIds.length === 0) {
    throw new Error("Select at least one menu product");
  }

  const outletObjectId = toObjectId(data.outletId);
  if (await FeaturedCollectionModel.exists({ id })) {
    throw new Error("A Featured Collection with this ID already exists");
  }

  if (data.active !== false && !data.promotion) {
    throw new Error("An active Featured Collection requires a collection promotion");
  }

  const normalizedPromotion = data.promotion
    ? normalizePromotion(data.promotion)
    : undefined;

  const productIds = await validateProductIds(data.outletId, data.productIds);

  if (normalizedPromotion) {
    await validatePromotionRewardItems(data.outletId, normalizedPromotion);
    await validatePromotionSelectors(data.outletId, productIds.map(String), normalizedPromotion);
  }

  if (data.active !== false) {
    await assertNoActiveProductOverlap(
      data.outletId,
      data.productIds,
      normalizedPromotion?.config ?? {},
    );
  }

  const collection = await FeaturedCollectionModel.create({
    id,
    outletId: outletObjectId,
    name: data.name.trim(),
    description: data.description?.trim() || undefined,
    displayOrder: Number.isFinite(Number(data.displayOrder)) ? Number(data.displayOrder) : 0,
    showOnHome: data.showOnHome !== false,
    active: data.active !== false,
    productIds,
  });

  if (normalizedPromotion) {
    await CollectionPromotionModel.create({
      id: `${id}-promotion`,
      outletId: outletObjectId,
      collectionId: id,
      ...normalizedPromotion,
    });
  }

  return collection;
};

export const updateFeaturedCollection = async (
  id: string,
  data: {
    name?: string;
    description?: string;
    displayOrder?: number;
    showOnHome?: boolean;
    active?: boolean;
    productIds?: string[];
    promotion?: CollectionPromotionInput | null;
  },
) => {
  const collection = await FeaturedCollectionModel.findOne({ id: normalizeId(id) });
  if (!collection) throw new Error("Featured Collection not found");

  if (data.productIds) {
    collection.productIds = await validateProductIds(
      String(collection.outletId),
      data.productIds,
    );
  }

  if (data.name !== undefined) {
    if (!data.name.trim()) throw new Error("Collection name is required");
    collection.name = data.name.trim();
  }
  if (data.description !== undefined) collection.description = data.description.trim() || undefined;
  if (data.displayOrder !== undefined) collection.displayOrder = Number(data.displayOrder);
  if (data.showOnHome !== undefined) collection.showOnHome = Boolean(data.showOnHome);
  if (data.active !== undefined) collection.active = Boolean(data.active);

  const nextActive =
    data.active !== undefined
      ? Boolean(data.active)
      : collection.active;

  const existingPromotion = await getPromotionForCollection(collection.id);
  const normalizedPromotion =
    data.promotion !== undefined && data.promotion !== null
      ? normalizePromotion(data.promotion)
      : undefined;

  if (normalizedPromotion) {
    await validatePromotionRewardItems(String(collection.outletId), normalizedPromotion);
    await validatePromotionSelectors(String(collection.outletId), collection.productIds.map(String), normalizedPromotion);
  }

  if (nextActive) {
    await assertNoActiveProductOverlap(
      String(collection.outletId),
      collection.productIds.map(String),
      normalizedPromotion?.config ?? existingPromotion?.config ?? {},
      collection.id,
    );
  }

  if (nextActive && data.promotion === null) {
    throw new Error("An active Featured Collection requires a collection promotion");
  }
  if (nextActive && data.promotion === undefined && !existingPromotion) {
    throw new Error("An active Featured Collection requires a collection promotion");
  }

  await collection.save();

  if (data.promotion !== undefined) {
    if (data.promotion === null) {
      await CollectionPromotionModel.deleteOne({ collectionId: collection.id });
    } else {
      const promotion = normalizedPromotion;
      if (!promotion) {
        throw new Error("Invalid collection promotion");
      }
      await CollectionPromotionModel.findOneAndUpdate(
        { collectionId: collection.id },
        {
          $set: {
            outletId: collection.outletId,
            collectionId: collection.id,
            ...promotion,
          },
          $setOnInsert: { id: `${collection.id}-promotion` },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    }
  }

  return collection;
};

export const deleteFeaturedCollection = async (id: string) => {
  const normalized = normalizeId(id);
  const deleted = await FeaturedCollectionModel.findOneAndDelete({ id: normalized });
  if (!deleted) throw new Error("Featured Collection not found");
  await CollectionPromotionModel.deleteOne({ collectionId: normalized });
};

export const createCollectionImageUpload = async (
  id: string,
  contentType: string,
) => {
  const collection = await FeaturedCollectionModel.findOne({ id: normalizeId(id) }).lean();
  if (!collection) throw new Error("Featured Collection not found");

  if (contentType !== "image/webp" && contentType !== "image/png" && contentType !== "image/jpeg") {
    throw new Error("Collection image must be WebP, PNG or JPEG");
  }

  const extension = contentType === "image/png" ? "png" : contentType === "image/jpeg" ? "jpg" : "webp";
  const assetKey = buildFeaturedCollectionAssetKey(normalizeId(id), extension);
  const uploadUrl = await createFeaturedCollectionUploadUrl(assetKey, contentType);
  return { uploadUrl, assetKey, maxBytes: 5 * 1024 * 1024 };
};

export const commitCollectionImageUpload = async (
  id: string,
  assetKey: string,
) => {
  const normalized = normalizeId(id);
  const collection = await FeaturedCollectionModel.findOne({ id: normalized });
  if (!collection) throw new Error("Featured Collection not found");

  const expectedPrefix = `webp/featured-collections/${normalized}/`;
  if (!assetKey.startsWith(expectedPrefix)) {
    throw new Error("Invalid collection image asset key");
  }

  const metadata = await assertFeaturedCollectionAssetExists(assetKey);
  if ((metadata.size ?? 0) > 5 * 1024 * 1024) {
    throw new Error("Collection image must be 5 MB or smaller");
  }

  collection.imageAssetKey = assetKey;
  await collection.save();
  return collection;
};

export const getFeaturedCollectionAdminList = async (outletId?: string) => {
  const filter = outletId ? { outletId: toObjectId(outletId) } : {};
  const collections = await FeaturedCollectionModel.find(filter)
    .sort({ outletId: 1, displayOrder: 1, createdAt: -1 })
    .lean();

  return Promise.all(
    collections.map(async (collection) => ({
      id: collection.id,
      outletId: String(collection.outletId),
      name: collection.name,
      description: collection.description,
      imageUrl: collection.imageAssetKey
        ? publicUrlForFeaturedCollectionKey(collection.imageAssetKey)
        : undefined,
      imageAssetKey: collection.imageAssetKey,
      displayOrder: collection.displayOrder,
      showOnHome: collection.showOnHome,
      active: collection.active,
      productIds: collection.productIds.map(String),
      promotion: await getPromotionForCollection(collection.id),
    })),
  );
};

export const getFeaturedCollectionSettings = async () => {
  const settings = await ensureSettings();
  return settings.toObject();
};

export const updateFeaturedCollectionSettings = async (data: {
  enabled?: boolean;
  title?: string;
  subtitle?: string;
  homeLimit?: number;
}) => {
  const settings = await ensureSettings();

  if (data.title !== undefined) settings.title = data.title.trim();
  if (data.subtitle !== undefined) settings.subtitle = data.subtitle.trim();
  if (data.enabled !== undefined) settings.enabled = Boolean(data.enabled);
  if (data.homeLimit !== undefined) {
    const limit = Math.floor(Number(data.homeLimit));
    if (!Number.isFinite(limit) || limit < 1 || limit > 20) {
      throw new Error("Home collection limit must be between 1 and 20");
    }
    settings.homeLimit = limit;
  }

  await settings.save();
  return settings;
};
