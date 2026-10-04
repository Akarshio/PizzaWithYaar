import { AddOn } from "../menu/addon.model.js";
import { MenuItem } from "../menu/menu.model.js";
import { calculateCollectionPromotion, getEffectiveCollectionContexts, isCollectionPromotionApplied } from "./collection-promotion.engine.js";
import { resolveConfiguredCollectionRewards } from "./collection-promotion.service.js";
import { getCollectionContextsForItems } from "./featured-collection.service.js";
import type {
  CollectionPricingLine,
  FeaturedCollectionCartInputItem,
  FeaturedCollectionCartPreview,
  FeaturedCollectionPromotionPreview,
  FeaturedCollectionRewardItem,
} from "./featured-collection.types.js";

const roundMoney = (value: number) =>
  Math.round(Math.max(0, value) * 100) / 100;

const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const toItem = async (
  outletId: string,
  input: FeaturedCollectionCartInputItem,
  sourceKey: string,
) => {
  if (!input.itemName?.trim()) throw new Error("Cart item name is required");
  if (!input.variant?.trim()) throw new Error(`Variant is required for ${input.itemName}`);
  if (!Number.isInteger(input.quantity) || input.quantity < 1) {
    throw new Error(`Invalid quantity for ${input.itemName}`);
  }

  const menuItem = await MenuItem.findOne({
    outletId,
    name: { $regex: `^${escapeRegex(input.itemName.trim())}$`, $options: "i" },
    active: true,
  }).lean();
  if (!menuItem) throw new Error(`Menu item "${input.itemName}" not found`);

  const variant = (menuItem as any).variants?.find(
    (candidate: any) =>
      candidate.active !== false &&
      String(candidate.name).toLowerCase() === input.variant.trim().toLowerCase(),
  );
  if (!variant) throw new Error(`Variant "${input.variant}" not available for "${input.itemName}"`);

  const addons: CollectionPricingLine["addons"] = [];
  let addonsTotal = 0;
  for (const inputAddon of input.addons ?? []) {
    if (!inputAddon?.name?.trim()) continue;

    const itemAddOnConfigs = Array.isArray((menuItem as any).addOns)
      ? (menuItem as any).addOns
      : [];
    const hasItemLevelAddOns = itemAddOnConfigs.length > 0;
    const configuredAddOn = itemAddOnConfigs.find(
      (candidate: any) =>
        candidate.active !== false &&
        String(candidate.name).trim().toLowerCase() ===
          inputAddon.name.trim().toLowerCase(),
    );

    if (hasItemLevelAddOns && !configuredAddOn) {
      throw new Error(
        `Add-on "${inputAddon.name}" is not available for "${input.itemName}"`,
      );
    }

    const addon = await AddOn.findOne({
      outletId,
      name: { $regex: `^${escapeRegex(inputAddon.name.trim())}$`, $options: "i" },
      active: true,
    }).lean();
    if (!addon) throw new Error(`Add-on "${inputAddon.name}" not found`);

    const addonQuantity = inputAddon.quantity ?? 1;
    if (!Number.isInteger(addonQuantity) || addonQuantity < 1) {
      throw new Error(`Invalid quantity for add-on "${inputAddon.name}"`);
    }

    const prices = (addon as any).prices ?? {};
    const rawVariant = input.variant.trim().toLowerCase();
    const addonPrice = prices[rawVariant];
    if (addonPrice === undefined) {
      throw new Error(`Add-on "${inputAddon.name}" is not available for variant "${input.variant}"`);
    }

    const normalizedAddonPrice = Number(addonPrice);
    if (!Number.isFinite(normalizedAddonPrice) || normalizedAddonPrice < 0) {
      throw new Error(`Invalid price for add-on "${inputAddon.name}"`);
    }

    addons.push({
      addonId: String((addon as any)._id),
      price: normalizedAddonPrice,
      quantity: addonQuantity,
    });
    addonsTotal += normalizedAddonPrice * addonQuantity;
  }

  const unitPrice = Number(variant.price);
  const itemTotal = (unitPrice + addonsTotal) * input.quantity;
  return {
    menuItem,
    line: {
      sourceKey,
      itemId: String((menuItem as any)._id),
      name: String((menuItem as any).name),
      category: String((menuItem as any).category ?? ""),
      variant: String(variant.name),
      quantity: input.quantity,
      unitPrice,
      addons,
      itemTotal,
    } satisfies CollectionPricingLine,
    variantName: String(variant.name),
  };
};

const chooseRewardVariant = (menuItem: any, requestedVariant?: string) => {
  const variants = Array.isArray(menuItem?.variants)
    ? menuItem.variants.filter((item: any) => item.active !== false && Number(item.price) >= 0)
    : [];
  if (variants.length === 0) throw new Error(`Reward item "${menuItem?.name ?? "Unknown"}" has no active variants`);

  if (requestedVariant?.trim()) {
    const match = variants.find(
      (item: any) => String(item.name).toLowerCase() === requestedVariant.trim().toLowerCase(),
    );
    if (!match) throw new Error(`Reward item "${menuItem.name}" does not have variant "${requestedVariant}"`);
    return match;
  }
  return [...variants].sort((a: any, b: any) => Number(a.price) - Number(b.price))[0];
};

const promotionMaxDiscount = (config: Record<string, unknown>) => {
  const raw = Number(config.maxDiscountAmount);
  return Number.isFinite(raw) && raw >= 0 ? raw : Number.POSITIVE_INFINITY;
};

const rewardKey = (itemId: string, variant: string) =>
  `${String(itemId)}::${String(variant).trim().toLowerCase()}`;

export const previewFeaturedCollectionCart = async (input: {
  outletId: string;
  items: FeaturedCollectionCartInputItem[];
}): Promise<FeaturedCollectionCartPreview> => {
  const outletId = input.outletId?.trim();
  if (!outletId) throw new Error("Outlet is required");

  if (!Array.isArray(input.items) || input.items.length === 0) {
    return {
      hasCollectionItems: false,
      couponLocked: false,
      subtotal: 0,
      generatedRewardGross: 0,
      collectionDiscount: 0,
      payableSubtotal: 0,
      promotions: [],
      rewardItems: [],
    };
  }

  const resolved = await Promise.all(
    input.items.map((item, index) => toItem(outletId, item, String(index))),
  );

  const subtotal = roundMoney(resolved.reduce((sum, item) => sum + item.line.itemTotal, 0));
  const allContexts = await getCollectionContextsForItems(
    outletId,
    resolved.map((item) => item.line.itemId),
  );
  const candidateContexts = allContexts.filter((context) => {
    const collectionLines = resolved
      .filter((item) => context.productIds.has(item.line.itemId))
      .map((item) => item.line);
    if (collectionLines.length === 0) return false;
    return isCollectionPromotionApplied(
      calculateCollectionPromotion(
        context.promotion.type,
        context.promotion.config,
        collectionLines,
      ),
    );
  });
  const contexts = getEffectiveCollectionContexts(
    candidateContexts,
    (context) =>
      resolved
        .filter((item) => context.productIds.has(item.line.itemId))
        .map((item) => item.line),
  );

  if (contexts.length === 0) {
    return {
      hasCollectionItems: false,
      couponLocked: false,
      subtotal,
      generatedRewardGross: 0,
      collectionDiscount: 0,
      payableSubtotal: subtotal,
      promotions: [],
      rewardItems: [],
    };
  }

  const promotions: FeaturedCollectionPromotionPreview[] = [];
  const rewardItems: FeaturedCollectionRewardItem[] = [];
  let collectionDiscount = 0;
  let generatedRewardGross = 0;
  const rewardConsumption = new Map<string, number>();

  for (const context of contexts) {
    const collectionLines = resolved
      .filter((item) => context.productIds.has(item.line.itemId))
      .map((item) => item.line);

    if (collectionLines.length === 0) continue;

    const calculation = calculateCollectionPromotion(
      context.promotion.type,
      context.promotion.config,
      collectionLines,
    );

    const promotionIndex = promotions.length;
    const baseDiscount = Math.max(0, Number(calculation.discount) || 0);
    promotions.push({
      collectionId: context.collectionId,
      promotionId: context.promotion.id,
      collectionName: context.collectionName,
      promotionName: context.promotion.name,
      type: context.promotion.type,
      label: calculation.label || context.promotion.label,
      discount: baseDiscount,
      ...(calculation.freeItemId ? { freeItemId: calculation.freeItemId } : {}),
      ...(calculation.freeQuantity ? { freeQuantity: calculation.freeQuantity } : {}),
      ...(calculation.rewardVariant ? { rewardVariant: calculation.rewardVariant } : {}),
    });
    collectionDiscount = roundMoney(collectionDiscount + baseDiscount);

    for (const rewardUnit of calculation.rewardUnits ?? []) {
      const candidates = resolved.filter(
        (item) =>
          item.line.itemId === rewardUnit.itemId &&
          (!rewardUnit.variant || item.variantName.toLowerCase() === rewardUnit.variant.toLowerCase()),
      );
      const rewardSource = rewardUnit.sourceKey
        ? candidates.find((item) => item.line.sourceKey === rewardUnit.sourceKey)
        : candidates[0];
      if (!rewardSource) {
        throw new Error(`Featured Collection reward item "${rewardUnit.itemId}" is not present in the current cart`);
      }

      const quantity = Math.max(1, Math.floor(rewardUnit.quantity));
      const key = rewardUnit.sourceKey
        ? `${rewardUnit.sourceKey}::${rewardKey(rewardUnit.itemId, rewardSource.variantName)}`
        : rewardKey(rewardUnit.itemId, rewardSource.variantName);
      const alreadyConsumed = rewardConsumption.get(key) ?? 0;
      const existingQuantity = Math.min(Math.max(0, rewardSource.line.quantity - alreadyConsumed), quantity);
      rewardConsumption.set(key, alreadyConsumed + existingQuantity);

      rewardItems.push({
        itemId: rewardUnit.itemId,
        itemName: String((rewardSource.menuItem as any).name),
        category: String((rewardSource.menuItem as any).category ?? ""),
        imageUrl: (rewardSource.menuItem as any).imageUrl,
        variant: rewardSource.variantName,
        quantity,
        generatedQuantity: 0,
        existingCartQuantity: existingQuantity,
        discountPercentage:
          context.promotion.type === "nth_item_percentage"
            ? Math.max(0, Math.min(100, Number(context.promotion.config.discountValue ?? 0)))
            : 100,
        originalUnitPrice: Number(rewardUnit.unitPrice),
        collectionId: context.collectionId,
        promotionId: context.promotion.id,
        collectionName: context.collectionName,
        promotionName: context.promotion.name,
        label: calculation.label || context.promotion.label,
      });
    }

    if (calculation.configuredRewardSelectors?.length && Number(calculation.configuredRewardQuantity ?? 0) > 0) {
      const configuredRewards = await resolveConfiguredCollectionRewards({
        outletId,
        selectors: calculation.configuredRewardSelectors,
        quantity: Number(calculation.configuredRewardQuantity),
      });

      const rewardDiscountPercentage = Math.max(
        0,
        Math.min(100, Number(calculation.rewardDiscountPercentage ?? 100)),
      );
      const maxDiscount = promotionMaxDiscount(context.promotion.config);
      let remainingDiscountCap = Math.max(0, maxDiscount - baseDiscount);
      let promotionRewardDiscount = 0;

      for (const reward of configuredRewards) {
        const key = rewardKey(reward.itemId, reward.variant);
        const alreadyConsumed = rewardConsumption.get(key) ?? 0;
        const cartQuantity = resolved
          .filter(
            (item) =>
              item.line.itemId === reward.itemId &&
              item.variantName.toLowerCase() === reward.variant.toLowerCase(),
          )
          .reduce((sum, item) => sum + item.line.quantity, 0);
        const existingQuantity = Math.min(
          Math.max(0, cartQuantity - alreadyConsumed),
          reward.quantity,
        );
        const generatedQuantity = Math.max(0, reward.quantity - existingQuantity);
        rewardConsumption.set(key, alreadyConsumed + existingQuantity);

        const grossReward = roundMoney(reward.unitPrice * reward.quantity);
        const desiredDiscount = roundMoney(grossReward * (rewardDiscountPercentage / 100));
        const rewardDiscount = Math.min(desiredDiscount, remainingDiscountCap);
        remainingDiscountCap = Math.max(0, remainingDiscountCap - rewardDiscount);
        promotionRewardDiscount = roundMoney(promotionRewardDiscount + rewardDiscount);
        collectionDiscount = roundMoney(collectionDiscount + rewardDiscount);
        generatedRewardGross = roundMoney(generatedRewardGross + reward.unitPrice * generatedQuantity);

        rewardItems.push({
          itemId: reward.itemId,
          itemName: reward.itemName,
          category: reward.category,
          imageUrl: reward.imageUrl,
          variant: reward.variant,
          quantity: reward.quantity,
          generatedQuantity,
          existingCartQuantity: existingQuantity,
          discountPercentage: reward.unitPrice > 0
            ? Math.max(0, Math.min(100, roundMoney((rewardDiscount / grossReward) * 100)))
            : 0,
          originalUnitPrice: reward.unitPrice,
          collectionId: context.collectionId,
          promotionId: context.promotion.id,
          collectionName: context.collectionName,
          promotionName: context.promotion.name,
          label: calculation.label || context.promotion.label,
        });
      }

      const promotion = promotions[promotionIndex];
      if (promotion) promotion.discount = roundMoney(promotion.discount + promotionRewardDiscount);
    }

    if (!calculation.configuredRewardSelectors?.length && calculation.freeItemId && calculation.freeQuantity) {
      const rewardMenuItem = await MenuItem.findOne({
        _id: calculation.freeItemId,
        outletId,
        active: true,
      }).lean();
      if (!rewardMenuItem) {
        throw new Error(`Configured reward item "${calculation.freeItemId}" is not active in this outlet`);
      }

      const variant = chooseRewardVariant(rewardMenuItem, calculation.rewardVariant);
      const quantity = Math.max(1, Math.floor(calculation.freeQuantity));
      const key = rewardKey(String(rewardMenuItem._id), String(variant.name));
      const alreadyConsumed = rewardConsumption.get(key) ?? 0;
      const cartQuantity = resolved
        .filter(
          (item) =>
            item.line.itemId === String(rewardMenuItem._id) &&
            item.variantName.toLowerCase() === String(variant.name).toLowerCase(),
        )
        .reduce((sum, item) => sum + item.line.quantity, 0);
      const existingQuantity = Math.min(Math.max(0, cartQuantity - alreadyConsumed), quantity);
      const generatedQuantity = quantity - existingQuantity;
      rewardConsumption.set(key, alreadyConsumed + existingQuantity);

      const maxDiscount = promotionMaxDiscount(context.promotion.config);
      const baseDiscount = Math.max(0, Number(calculation.discount) || 0);
      const remainingDiscountCap = Math.max(0, maxDiscount - baseDiscount);
      const rewardGross = roundMoney(Number(variant.price) * quantity);
      const rewardDiscount = Math.min(rewardGross, remainingDiscountCap);
      const actualRewardDiscountPercentage = rewardGross > 0
        ? Math.max(0, Math.min(100, roundMoney((rewardDiscount / rewardGross) * 100)))
        : 0;
      collectionDiscount = roundMoney(collectionDiscount + rewardDiscount);
      generatedRewardGross = roundMoney(generatedRewardGross + Number(variant.price) * generatedQuantity);

      rewardItems.push({
        itemId: String(rewardMenuItem._id),
        itemName: String(rewardMenuItem.name),
        category: String(rewardMenuItem.category ?? ""),
        imageUrl: rewardMenuItem.imageUrl,
        variant: String(variant.name),
        quantity,
        generatedQuantity,
        existingCartQuantity: existingQuantity,
        discountPercentage: actualRewardDiscountPercentage,
        originalUnitPrice: Number(variant.price),
        collectionId: context.collectionId,
        promotionId: context.promotion.id,
        collectionName: context.collectionName,
        promotionName: context.promotion.name,
        label: calculation.label || context.promotion.label,
      });

      const promotion = promotions[promotionIndex];
      if (promotion) promotion.discount = roundMoney(promotion.discount + rewardDiscount);
    }
  }

  return {
    hasCollectionItems: true,
    couponLocked: contexts.some(
      (context) => context.promotion.config.stacking?.blockCustomerCoupons !== false,
    ),
    subtotal,
    generatedRewardGross: roundMoney(generatedRewardGross),
    collectionDiscount: roundMoney(collectionDiscount),
    payableSubtotal: roundMoney(Math.max(0, subtotal + generatedRewardGross - collectionDiscount)),
    promotions,
    rewardItems,
  };
};
