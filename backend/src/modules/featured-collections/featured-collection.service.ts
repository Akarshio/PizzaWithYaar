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
} from "./featured-collection.types.js";
import { COLLECTION_PROMOTION_TYPES } from "./featured-collection.types.js";
import {
  assertFeaturedCollectionAssetExists,
  buildFeaturedCollectionAssetKey,
  createFeaturedCollectionUploadUrl,
  publicUrlForFeaturedCollectionKey,
} from "./featured-collection.storage.js";
import { MenuItem } from "../menu/menu.model.js";
import { AddOn } from "../menu/addon.model.js";
import { calculateCollectionPromotion } from "./collection-promotion.engine.js";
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

const roundMoney = (value: number) => Math.round(Math.max(0, value) * 100) / 100;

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
  if (promotion.type === "percentage") return `${value}% OFF`;
  if (promotion.type === "flat") return `₹${Math.round(value)} OFF`;
  if (promotion.type === "bogo") return "Buy 1 Get 1 Free";
  if (promotion.type === "buy_x_get_y_free") {
    return `Buy ${Number(config.buyQuantity ?? 1)} Get ${Number(config.getQuantity ?? 1)} Free`;
  }
  if (promotion.type === "buy_x_get_y_discount") {
    return `Buy ${Number(config.buyQuantity ?? 1)} Get ${Number(config.getQuantity ?? 1)} at ${Number(config.getDiscountPercentage ?? 0)}% OFF`;
  }
  if (promotion.type === "second_item_percentage") return `2nd item ${value}% OFF`;
  if (promotion.type === "fixed_combo_price" || promotion.type === "mix_match_fixed_price" || promotion.type === "any_x_fixed_price") {
    return `${Number(config.bundleQuantity ?? 2)} for ₹${Math.round(Number(config.fixedPrice ?? 0))}`;
  }
  return promotion.name;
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
  const variants = (item.variants ?? []).map((variant: any) => {
    const originalPrice = Number(variant.price ?? 0);
    let discountedPrice: number | null = null;

    if (promotion?.type === "percentage") {
      discountedPrice = Math.max(
        0,
        Math.round((originalPrice * (1 - Number(promotion.config.discountValue ?? 0) / 100)) * 100) / 100,
      );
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
    addOns: item.addOns ?? [],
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
  exceptCollectionId?: string,
) => {
  if (productIds.length === 0) return;

  const otherCollections = await FeaturedCollectionModel.find({
    outletId: toObjectId(outletId),
    active: true,
    id: exceptCollectionId ? { $ne: exceptCollectionId } : { $exists: true },
    productIds: { $in: productIds.map(toObjectId) },
  }).select("id name productIds").lean();

  if (otherCollections.length === 0) return;

  const overlappingNames = otherCollections.map((item) => item.name).join(", ");
  throw new Error(
    `A product cannot belong to two active Featured Collections at the same outlet. Overlap found with: ${overlappingNames}`,
  );
};

const validatePromotionConfig = (
  type: CollectionPromotionInput["type"],
  config: CollectionPromotionInput["config"] = {},
) => {
  const numberValue = (key: string) => Number((config as Record<string, unknown>)[key] ?? 0);
  const positiveInteger = (key: string, fallback = 1) => {
    const raw = (config as Record<string, unknown>)[key];
    if (raw == null || raw === "") return fallback;
    const value = Number(raw);
    if (!Number.isFinite(value) || !Number.isInteger(value) || value < 1) {
      throw new Error(`${key} must be an integer of at least 1`);
    }
    return value;
  };
  const percentValue = (key = "discountValue") => {
    const value = numberValue(key);
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw new Error(`${key} must be between 0 and 100`);
    }
  };
  const requirePositiveInteger = (key: string) => {
    const raw = (config as Record<string, unknown>)[key];
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 1 || !Number.isInteger(value)) {
      throw new Error(`${key} must be an integer of at least 1`);
    }
  };

  const validateCommon = () => {
    if (config.maxDiscountAmount != null && (!Number.isFinite(Number(config.maxDiscountAmount)) || Number(config.maxDiscountAmount) < 0)) {
      throw new Error("maxDiscountAmount cannot be negative");
    }
    if (config.maxApplicationsPerOrder != null) {
      requirePositiveInteger("maxApplicationsPerOrder");
    }
    if (config.priority != null && (!Number.isFinite(Number(config.priority)) || Number(config.priority) < 0)) {
      throw new Error("priority must be a non-negative number");
    }
    if (config.limits) {
      for (const [key, value] of Object.entries(config.limits)) {
        if (value == null) continue;
        if (!Number.isFinite(Number(value)) || Number(value) < 1 || !Number.isInteger(Number(value))) {
          throw new Error(`limits.${key} must be an integer of at least 1`);
        }
      }
    }
    if (config.eligibility) {
      const min = config.eligibility.minimumOrderCount;
      const max = config.eligibility.maximumOrderCount;
      const validAudiences = new Set(["everyone", "new_users", "existing_users", "returning_users"]);
      if (config.eligibility.audience != null && !validAudiences.has(config.eligibility.audience)) {
        throw new Error("Invalid customer eligibility audience");
      }
      if (min != null && (!Number.isFinite(Number(min)) || Number(min) < 0 || !Number.isInteger(Number(min)))) {
        throw new Error("eligibility.minimumOrderCount must be a non-negative integer");
      }
      if (max != null && (!Number.isFinite(Number(max)) || Number(max) < 0 || !Number.isInteger(Number(max)))) {
        throw new Error("eligibility.maximumOrderCount must be a non-negative integer");
      }
      if (min != null && max != null && Number(min) > Number(max)) {
        throw new Error("eligibility.minimumOrderCount must not exceed maximumOrderCount");
      }
    }
    if (config.addonMaxQuantity != null) {
      requirePositiveInteger("addonMaxQuantity");
    }
  };

  validateCommon();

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
      if (type === "nth_item_percentage" && positiveInteger("nth", 2) < 2) {
        throw new Error("nth must be at least 2");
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

const validatePromotionSelectors = async (
  outletId: string,
  collectionProductIds: string[],
  promotion: ReturnType<typeof normalizePromotion>,
) => {
  const config = promotion.config;
  const selectorGroups = [
    ["eligibleItems", config.eligibleItems],
    ["buyItems", config.buyItems],
    ["getItems", config.getItems],
    ["bundleItems", config.bundleItems],
    ["rewardSelection", config.rewardSelection?.itemId ? [{ itemId: config.rewardSelection.itemId, variants: config.rewardSelection.variants }] : undefined],
  ] as const;

  const allIds = new Set<string>();
  for (const [, selectors] of selectorGroups) {
    for (const selector of selectors ?? []) {
      if (!selector?.itemId) throw new Error("Promotion selectors require an itemId");
      allIds.add(String(selector.itemId));
    }
  }
  if (config.rewardItemId) allIds.add(String(config.rewardItemId));
  for (const tier of config.tiers ?? []) {
    if (tier?.freeItemId) allIds.add(String(tier.freeItemId));
  }

  if (allIds.size > 0) {
    const validItems = await MenuItem.find({
      outletId: toObjectId(outletId),
      _id: { $in: [...allIds].map(toObjectId) },
      active: true,
    }).lean();
    const validMap = new Map(validItems.map((item) => [String(item._id), item]));

    for (const [, selectors] of selectorGroups) {
      for (const selector of selectors ?? []) {
        const item = validMap.get(String(selector.itemId));
        if (!item) throw new Error("Every promotion selector must reference an active product in the selected outlet");
        if (selector === undefined) continue;
        const variants = Array.isArray(selector.variants) ? selector.variants : [];
        for (const variant of variants) {
          if (!item.variants.some((candidate: any) => String(candidate.name).toLowerCase() === String(variant).toLowerCase())) {
            throw new Error(`Variant "${variant}" is not available for the selected promotion product`);
          }
        }
      }
    }

    const collectionIds = new Set(collectionProductIds.map(String));
    for (const key of ["eligibleItems", "buyItems", "getItems", "bundleItems"] as const) {
      for (const selector of config[key] ?? []) {
        if (!collectionIds.has(String(selector.itemId))) {
          throw new Error(`${key} can only target products inside this Featured Collection`);
        }
      }
    }

    if (config.rewardSelection?.itemId && !collectionIds.has(String(config.rewardSelection.itemId))) {
      throw new Error("Nth-item reward selection must target a product inside this Featured Collection");
    }

    if (promotion.type === "fixed_combo_price" && config.bundleItems?.length) {
      const bundleQuantity = Number(config.bundleQuantity ?? 0);
      const slotCount = config.bundleItems.length;
      if (!Number.isInteger(bundleQuantity) || bundleQuantity < 1 || slotCount !== bundleQuantity) {
        throw new Error("Fixed combo requires exactly one selector per configured bundle slot");
      }
    }
  }

  if (config.rewardSelection?.mode === "specific_product" && !config.rewardSelection.itemId) {
    throw new Error("Specific-product reward selection requires a product");
  }
  if (config.rewardSelection?.mode === "specific_variant") {
    if (!config.rewardSelection.itemId || !config.rewardSelection.variants?.length) {
      throw new Error("Specific-variant reward selection requires a product and at least one variant");
    }
  }

  if (config.addonTarget) {
    if (!collectionProductIds.map(String).includes(String(config.addonTarget.itemId))) {
      throw new Error("Add-on target must reference a product inside this Featured Collection");
    }
    const targetItem = await MenuItem.findOne({
      _id: toObjectId(config.addonTarget.itemId),
      outletId: toObjectId(outletId),
      active: true,
    }).lean();
    if (!targetItem) throw new Error("Add-on target product is not active in the selected outlet");
    for (const variant of config.addonTarget.variants ?? []) {
      if (!targetItem.variants.some((candidate: any) => String(candidate.name).toLowerCase() === String(variant).toLowerCase())) {
        throw new Error(`Add-on target variant "${variant}" is not available for that product`);
      }
    }
  }

  if (config.addonIds?.length) {
    const activeAddons = await AddOn.find({
      outletId: toObjectId(outletId),
      _id: { $in: config.addonIds.map(toObjectId) },
      active: true,
    }).select("_id").lean();
    if (activeAddons.length !== new Set(config.addonIds.map(String)).size) {
      throw new Error("Every selected promotion add-on must belong to the selected outlet and be active");
    }
  }

  const rewardChecks: Array<{ itemId: string; variant?: string }> = [];
  if (config.rewardItemId) rewardChecks.push({ itemId: String(config.rewardItemId), variant: config.rewardVariant });
  for (const tier of config.tiers ?? []) {
    if (tier?.freeItemId) rewardChecks.push({ itemId: String(tier.freeItemId), variant: tier.rewardVariant });
  }
  for (const reward of rewardChecks) {
    const item = await MenuItem.findOne({
      _id: toObjectId(reward.itemId),
      outletId: toObjectId(outletId),
      active: true,
    }).lean();
    if (!item) throw new Error("Every configured reward item must belong to the selected outlet and be active");
    if (reward.variant && !item.variants.some((candidate: any) => String(candidate.name).toLowerCase() === reward.variant!.toLowerCase())) {
      throw new Error(`Reward variant "${reward.variant}" is not available for the configured reward item`);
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
  config.stacking = {
    blockCustomerCoupons: config.stacking?.blockCustomerCoupons !== false,
    allowFeaturedCollectionStacking: config.stacking?.allowFeaturedCollectionStacking !== false,
    allowOutletOffers: config.stacking?.allowOutletOffers === true,
    ...config.stacking,
  };
  config.eligibility = {
    audience: "everyone",
    ...config.eligibility,
  };
  config.priority = Number.isFinite(Number(config.priority)) ? Math.max(0, Number(config.priority)) : 100;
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
  }).select("_id").lean();

  const validIds = new Set(validItems.map((item) => String(item._id)));
  for (const rewardId of rewardIds) {
    if (!validIds.has(rewardId)) {
      throw new Error("Every configured free-item reward must belong to the selected outlet and be active");
    }
  }
};


export const previewFeaturedCollectionPromotion = async (input: {
  outletId: string;
  promotion: CollectionPromotionInput;
  items: Array<{ itemId: string; variant: string; quantity: number }>;
}) => {
  const normalized = normalizePromotion(input.promotion);
  const itemIds = [...new Set(input.items.map((item) => String(item.itemId)))];
  if (itemIds.length === 0) throw new Error("Preview requires at least one product");

  const menuItems = await MenuItem.find({
    outletId: toObjectId(input.outletId),
    _id: { $in: itemIds.map(toObjectId) },
    active: true,
  }).lean();
  const byId = new Map(menuItems.map((item) => [String(item._id), item]));

  const lines = input.items.map((item) => {
    if (!Number.isInteger(item.quantity) || item.quantity < 1) {
      throw new Error("Preview quantity must be at least 1");
    }
    const menuItem = byId.get(String(item.itemId));
    if (!menuItem) throw new Error("Preview product is not active in this outlet");
    const variant = menuItem.variants.find(
      (candidate: any) => String(candidate.name).toLowerCase() === String(item.variant).toLowerCase(),
    );
    if (!variant) throw new Error(`Variant "${item.variant}" is not available for preview product`);
    const unitPrice = Number(variant.price);
    return {
      itemId: String(menuItem._id),
      name: String(menuItem.name),
      category: String(menuItem.category ?? ""),
      variant: String(variant.name),
      quantity: item.quantity,
      unitPrice,
      addons: [],
      itemTotal: unitPrice * item.quantity,
    };
  });

  const calculation = calculateCollectionPromotion(
    normalized.type,
    normalized.config,
    lines,
  );
  const subtotal = roundMoney(lines.reduce((sum, line) => sum + line.itemTotal, 0));
  const discount = roundMoney(Math.min(subtotal, calculation.discount));

  return {
    subtotal,
    discount,
    payableSubtotal: roundMoney(Math.max(0, subtotal - discount)),
    label: calculation.label,
    rewardUnits: calculation.rewardUnits ?? [],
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
          ? {
              _id: { $in: ids },
              outletId: toObjectId(outletId),
              active: true,
            }
          : {
              _id: { $in: ids },
              active: true,
            },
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
        .map((item: (typeof items)[number]) => toProductPreview(item, promotion));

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
      .map((item: (typeof items)[number]) => toProductPreview(item, promotion)),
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

  if (normalizedPromotion) {
    await validatePromotionRewardItems(data.outletId, normalizedPromotion);
    await validatePromotionSelectors(data.outletId, data.productIds, normalizedPromotion);
  }

  await assertNoActiveProductOverlap(data.outletId, data.productIds);
  const productIds = await validateProductIds(data.outletId, data.productIds);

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

  if (nextActive) {
    await assertNoActiveProductOverlap(
      String(collection.outletId),
      collection.productIds.map(String),
      collection.id,
    );
  }

  const existingPromotion = await getPromotionForCollection(collection.id);
  const normalizedPromotion =
    data.promotion !== undefined && data.promotion !== null
      ? normalizePromotion(data.promotion)
      : undefined;

  if (normalizedPromotion) {
    await validatePromotionRewardItems(String(collection.outletId), normalizedPromotion);
    await validatePromotionSelectors(String(collection.outletId), collection.productIds.map(String), normalizedPromotion);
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
