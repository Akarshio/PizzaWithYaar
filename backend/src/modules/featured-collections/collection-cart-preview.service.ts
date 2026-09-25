import { AddOn } from "../menu/addon.model.js";
import { MenuItem } from "../menu/menu.model.js";
import {
  calculateCollectionPromotion,
  getEffectiveCollectionContexts,
} from "./collection-promotion.engine.js";
import {
  getCollectionContextsForItems,
} from "./featured-collection.service.js";
import type {
  CollectionPricingLine,
  FeaturedCollectionCartInputItem,
  FeaturedCollectionCartPreview,
  FeaturedCollectionRewardItem,
  FeaturedCollectionPromotionPreview,
} from "./featured-collection.types.js";

const roundMoney = (value: number) =>
  Math.round(Math.max(0, value) * 100) / 100;

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const toItem = async (
  outletId: string,
  input: FeaturedCollectionCartInputItem,
) => {
  if (!input.itemName?.trim()) {
    throw new Error("Cart item name is required");
  }
  if (!input.variant?.trim()) {
    throw new Error(`Variant is required for ${input.itemName}`);
  }
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new Error(`Invalid quantity for ${input.itemName}`);
  }

  const menuItem = await MenuItem.findOne({
    outletId,
    name: {
      $regex: `^${escapeRegex(input.itemName.trim())}$`,
      $options: "i",
    },
    active: true,
  }).lean();

  if (!menuItem) {
    throw new Error(`Menu item "${input.itemName}" not found`);
  }

  const variant = (menuItem as any).variants?.find(
    (candidate: any) =>
      String(candidate.name).toLowerCase() ===
      input.variant.trim().toLowerCase(),
  );

  if (!variant) {
    throw new Error(
      `Variant "${input.variant}" not available for "${input.itemName}"`,
    );
  }

  const addons: CollectionPricingLine["addons"] = [];
  let addonsTotal = 0;

  for (const inputAddon of input.addons ?? []) {
    if (!inputAddon?.name?.trim()) continue;

    const addon = await AddOn.findOne({
      outletId,
      name: {
        $regex: `^${escapeRegex(inputAddon.name.trim())}$`,
        $options: "i",
      },
      active: true,
    }).lean();

    if (!addon) {
      throw new Error(`Add-on "${inputAddon.name}" not found`);
    }

    const addonQuantity = inputAddon.quantity ?? 1;
    if (!Number.isInteger(addonQuantity) || addonQuantity < 1) {
      throw new Error(`Invalid quantity for add-on "${inputAddon.name}"`);
    }

    const prices = (addon as any).prices ?? {};
    const rawVariant = input.variant.trim();
    const addonPrice =
      prices[rawVariant] ??
      prices[rawVariant.toLowerCase()] ??
      prices[rawVariant.toUpperCase()];

    if (addonPrice === undefined) {
      throw new Error(
        `Add-on "${inputAddon.name}" is not available for variant "${input.variant}"`,
      );
    }

    const normalizedAddonPrice = Number(addonPrice);
    if (!Number.isFinite(normalizedAddonPrice) || normalizedAddonPrice < 0) {
      throw new Error(
        `Invalid price for add-on "${inputAddon.name}"`,
      );
    }

    addons.push({
      addonId: String((addon as any)._id),
      price: normalizedAddonPrice,
      quantity: addonQuantity,
    });
    addonsTotal += normalizedAddonPrice * addonQuantity;
  }

  const unitPrice = Number(variant.price) + addonsTotal;
  const itemTotal = unitPrice * input.quantity;

  return {
    menuItem,
    line: {
      itemId: String((menuItem as any)._id),
      name: String((menuItem as any).name),
      category: String((menuItem as any).category ?? ""),
      variant: String(variant.name),
      quantity: input.quantity,
      unitPrice: Number(variant.price),
      addons,
      itemTotal,
    } satisfies CollectionPricingLine,
    variantName: String(variant.name),
  };
};

const chooseRewardVariant = (
  menuItem: any,
  requestedVariant?: string,
) => {
  const variants = Array.isArray(menuItem?.variants)
    ? menuItem.variants.filter((item: any) => Number(item.price) >= 0)
    : [];

  if (variants.length === 0) {
    throw new Error(`Reward item "${menuItem?.name ?? "Unknown"}" has no active variants`);
  }

  if (requestedVariant?.trim()) {
    const match = variants.find(
      (item: any) =>
        String(item.name).toLowerCase() ===
        requestedVariant.trim().toLowerCase(),
    );
    if (!match) {
      throw new Error(
        `Reward item "${menuItem.name}" does not have variant "${requestedVariant}"`,
      );
    }
    return match;
  }

  return [...variants].sort(
    (a: any, b: any) => Number(a.price) - Number(b.price),
  )[0];
};

export const previewFeaturedCollectionCart = async (input: {
  outletId: string;
  items: FeaturedCollectionCartInputItem[];
}): Promise<FeaturedCollectionCartPreview> => {
  if (!input.outletId?.trim()) {
    throw new Error("Outlet is required");
  }
  if (!Array.isArray(input.items) || input.items.length === 0) {
    return {
      hasCollectionItems: false,
      couponLocked: false,
      subtotal: 0,
      collectionDiscount: 0,
      payableSubtotal: 0,
      promotions: [],
      rewardItems: [],
    };
  }

  const resolved = await Promise.all(
    input.items.map((item) => toItem(input.outletId.trim(), item)),
  );

  const subtotal = roundMoney(
    resolved.reduce((sum, item) => sum + item.line.itemTotal, 0),
  );

  const contexts = getEffectiveCollectionContexts(
    await getCollectionContextsForItems(
      input.outletId.trim(),
      resolved.map((item) => item.line.itemId),
    ),
  );

  if (contexts.length === 0) {
    return {
      hasCollectionItems: false,
      couponLocked: false,
      subtotal,
      collectionDiscount: 0,
      payableSubtotal: subtotal,
      promotions: [],
      rewardItems: [],
    };
  }

  const promotions: FeaturedCollectionPromotionPreview[] = [];
  const rewardItems: FeaturedCollectionRewardItem[] = [];
  let collectionDiscount = 0;

  for (const context of contexts) {
    const collectionLines = resolved
      .filter((item) => context.productIds.has(item.line.itemId))
      .map((item) => item.line);

    const calculation = calculateCollectionPromotion(
      context.promotion.type,
      context.promotion.config,
      collectionLines,
    );

    const discount = Math.min(
      Math.max(0, subtotal - collectionDiscount),
      Math.max(0, Number(calculation.discount) || 0),
    );

    collectionDiscount = roundMoney(collectionDiscount + discount);

    promotions.push({
      collectionId: context.collectionId,
      promotionId: context.promotion.id,
      collectionName: context.collectionName,
      promotionName: context.promotion.name,
      type: context.promotion.type,
      label: calculation.label || context.promotion.label,
      discount,
      ...(calculation.freeItemId
        ? { freeItemId: calculation.freeItemId }
        : {}),
      ...(calculation.freeQuantity
        ? { freeQuantity: calculation.freeQuantity }
        : {}),
      ...(calculation.rewardVariant
        ? { rewardVariant: calculation.rewardVariant }
        : {}),
    });

    for (const rewardUnit of calculation.rewardUnits ?? []) {
      const rewardSource = resolved.find(
        (item) =>
          item.line.itemId === rewardUnit.itemId &&
          (!rewardUnit.variant ||
            item.variantName.toLowerCase() === rewardUnit.variant.toLowerCase()),
      );

      if (!rewardSource) {
        throw new Error(
          `Featured Collection reward item "${rewardUnit.itemId}" is not present in the current cart`,
        );
      }

      rewardItems.push({
        itemId: rewardUnit.itemId,
        itemName: String((rewardSource.menuItem as any).name),
        category: String((rewardSource.menuItem as any).category ?? ""),
        imageUrl: (rewardSource.menuItem as any).imageUrl,
        variant: rewardSource.variantName,
        quantity: Math.max(1, Math.floor(rewardUnit.quantity)),
        originalUnitPrice: Number(rewardUnit.unitPrice),
        collectionId: context.collectionId,
        promotionId: context.promotion.id,
        collectionName: context.collectionName,
        promotionName: context.promotion.name,
        label: calculation.label || context.promotion.label,
      });
    }

    if (calculation.freeItemId && calculation.freeQuantity) {
      const rewardMenuItem = await MenuItem.findOne({
        _id: calculation.freeItemId,
        outletId: input.outletId.trim(),
        active: true,
      }).lean();

      if (!rewardMenuItem) {
        throw new Error(
          `Configured reward item "${calculation.freeItemId}" is not active in this outlet`,
        );
      }

      const variant = chooseRewardVariant(
        rewardMenuItem,
        calculation.rewardVariant,
      );

      rewardItems.push({
        itemId: String((rewardMenuItem as any)._id),
        itemName: String((rewardMenuItem as any).name),
        category: String((rewardMenuItem as any).category ?? ""),
        imageUrl: (rewardMenuItem as any).imageUrl,
        variant: String(variant.name),
        quantity: Math.max(1, Math.floor(calculation.freeQuantity)),
        originalUnitPrice: Number(variant.price),
        collectionId: context.collectionId,
        promotionId: context.promotion.id,
        collectionName: context.collectionName,
        promotionName: context.promotion.name,
        label: calculation.label || context.promotion.label,
      });
    }
  }

  return {
    hasCollectionItems: true,
    couponLocked: contexts.some(
      (context) => context.promotion.config.stacking?.blockCustomerCoupons !== false,
    ),
    subtotal,
    collectionDiscount: roundMoney(collectionDiscount),
    payableSubtotal: roundMoney(
      Math.max(0, subtotal - collectionDiscount),
    ),
    promotions,
    rewardItems,
  };
};
