import mongoose from "mongoose";
import { MenuItem } from "../menu/menu.model.js";
import { calculateCollectionPromotion, getEffectiveCollectionContexts, isCollectionPromotionApplied } from "./collection-promotion.engine.js";
import { resolveConfiguredCollectionRewards } from "./collection-promotion.service.js";
import type {
  CollectionPricingLine,
  CollectionPromotionType,
  FeaturedCollectionRewardItem,
} from "./featured-collection.types.js";
import type { CollectionContext } from "./featured-collection.types.js";

export type CollectionOrderInputReward = {
  itemName: string;
  variant: string;
  quantity: number;
  addons?: { name: string; quantity?: number }[];
  promotional?: {
    type: "collection_reward";
    collectionId: string;
    promotionId: string;
  };
};

export type CollectionOrderBaseItem = {
  itemId: mongoose.Types.ObjectId;
  name: string;
  variant: string;
  quantity: number;
  unitPrice: number;
  addons: {
    addonId: mongoose.Types.ObjectId;
    name: string;
    price: number;
    quantity: number;
  }[];
  itemTotal: number;
};

export type CollectionOrderPromotion = {
  collectionId: string;
  promotionId: string;
  collectionName: string;
  promotionName: string;
  promotionType: CollectionPromotionType;
  label: string;
  discount: number;
};

export type CollectionOrderReward = FeaturedCollectionRewardItem & {
  source: "cart_unit" | "configured_item";
  sourceKey?: string;
  item: CollectionOrderBaseItem;
};

const roundMoney = (value: number) =>
  Math.round(Math.max(0, value) * 100) / 100;

const itemAddonsPerUnit = (item: CollectionOrderBaseItem) =>
  item.addons.reduce((sum, addon) => sum + Number(addon.price) * Number(addon.quantity), 0);

const lineTotal = (item: CollectionOrderBaseItem, quantity = item.quantity) =>
  roundMoney((Number(item.unitPrice) + itemAddonsPerUnit(item)) * Math.max(0, quantity));

const chooseRewardVariant = (menuItem: any, requestedVariant?: string) => {
  const variants = Array.isArray(menuItem?.variants)
    ? menuItem.variants.filter((variant: any) => variant?.active !== false && Number(variant.price) >= 0)
    : [];

  if (variants.length === 0) {
    throw new Error(`Reward item "${menuItem?.name ?? "Unknown"}" has no active variants`);
  }

  if (requestedVariant?.trim()) {
    const match = variants.find(
      (variant: any) => String(variant.name).toLowerCase() === requestedVariant.trim().toLowerCase(),
    );
    if (!match) throw new Error(`Reward item "${menuItem.name}" does not have variant "${requestedVariant}"`);
    return match;
  }

  return [...variants].sort((a: any, b: any) => Number(a.price) - Number(b.price))[0];
};

const collectionLinesForContext = (
  items: CollectionOrderBaseItem[],
  context: CollectionContext,
): CollectionPricingLine[] =>
  items
    .map((item, index) => ({ item, index }))
    .filter(({ item }) => context.productIds.has(String(item.itemId)))
    .map(({ item, index }) => ({
      sourceKey: String(index),
      itemId: String(item.itemId),
      name: item.name,
      variant: item.variant,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      addons: item.addons.map((addon) => ({
        addonId: String(addon.addonId),
        price: addon.price,
        quantity: addon.quantity,
      })),
      itemTotal: item.itemTotal,
    }));

const findSourceItem = (
  baseItems: CollectionOrderBaseItem[],
  reward: { itemId: string; variant?: string; sourceKey?: string; lineIndex?: number },
) => {
  if (reward.sourceKey) {
    const index = Number(reward.sourceKey);
    if (Number.isInteger(index) && baseItems[index]) return baseItems[index];
  }
  if (reward.lineIndex != null && baseItems[reward.lineIndex]) return baseItems[reward.lineIndex];
  return baseItems.find(
    (item) =>
      String(item.itemId) === String(reward.itemId) &&
      (!reward.variant || item.variant.toLowerCase() === reward.variant.toLowerCase()),
  );
};

const promotionMaxDiscount = (config: Record<string, unknown>) => {
  const raw = Number(config.maxDiscountAmount);
  return Number.isFinite(raw) && raw >= 0 ? raw : Number.POSITIVE_INFINITY;
};

export const applyFeaturedCollectionPricing = async (args: {
  outletId: string;
  baseItems: CollectionOrderBaseItem[];
  contexts: CollectionContext[];
  deliveryCharge: number;
  rewardInputs?: CollectionOrderInputReward[];
}) => {
  if (args.contexts.length === 0) return null;

  const candidateContexts = args.contexts.filter((context) => {
    const lines = collectionLinesForContext(args.baseItems, context);
    if (lines.length === 0) return false;
    return isCollectionPromotionApplied(
      calculateCollectionPromotion(
        context.promotion.type,
        context.promotion.config,
        lines,
      ),
    );
  });
  const effectiveContexts = getEffectiveCollectionContexts(
    candidateContexts,
    (context) => collectionLinesForContext(args.baseItems, context),
  );
  if (effectiveContexts.length === 0) return null;

  const promotions: CollectionOrderPromotion[] = [];
  const generatedRewards: CollectionOrderReward[] = [];
  let collectionDiscount = 0;
  const rewardAllocations = new Map<number, number>();

  for (const context of effectiveContexts) {
    const lines = collectionLinesForContext(args.baseItems, context);
    if (lines.length === 0) continue;

    const calculation = calculateCollectionPromotion(
      context.promotion.type,
      context.promotion.config,
      lines,
    );

    const baseDiscount = roundMoney(calculation.discount);
    collectionDiscount = roundMoney(collectionDiscount + baseDiscount);
    const promotionIndex = promotions.length;
    promotions.push({
      collectionId: context.collectionId,
      promotionId: context.promotion.id,
      collectionName: context.collectionName,
      promotionName: context.promotion.name,
      promotionType: context.promotion.type,
      label: calculation.label || context.promotion.label,
      discount: baseDiscount,
    });

    for (const rewardUnit of calculation.rewardUnits ?? []) {
      const sourceItem = findSourceItem(args.baseItems, rewardUnit);
      if (!sourceItem) {
        throw new Error(`Featured Collection reward item "${rewardUnit.itemId}" is not present in the current order`);
      }

      const quantity = Math.max(1, Math.floor(rewardUnit.quantity));
      const sourceIndex = args.baseItems.indexOf(sourceItem);
      const alreadyAllocated = rewardAllocations.get(sourceIndex) ?? 0;
      const remainingSourceQuantity = Math.max(0, sourceItem.quantity - alreadyAllocated);
      if (quantity > remainingSourceQuantity) {
        throw new Error("Featured Collection reward quantity exceeds the cart quantity");
      }
      rewardAllocations.set(sourceIndex, alreadyAllocated + quantity);

      const rewardUnitPrice = Number(rewardUnit.unitPrice);
      const rewardItem: CollectionOrderBaseItem = {
        itemId: sourceItem.itemId,
        name: sourceItem.name,
        variant: sourceItem.variant,
        quantity,
        unitPrice: rewardUnitPrice,
        addons: sourceItem.addons,
        itemTotal: lineTotal(sourceItem, quantity),
      };

      generatedRewards.push({
        source: "cart_unit",
        sourceKey: rewardUnit.sourceKey,
        itemId: String(sourceItem.itemId),
        itemName: sourceItem.name,
        category: "",
        variant: sourceItem.variant,
        quantity,
        discountPercentage:
          context.promotion.type === "nth_item_percentage"
            ? Math.max(0, Math.min(100, Number(context.promotion.config.discountValue ?? 0)))
            : 100,
        originalUnitPrice: rewardUnitPrice,
        collectionId: context.collectionId,
        promotionId: context.promotion.id,
        collectionName: context.collectionName,
        promotionName: context.promotion.name,
        label: calculation.label || context.promotion.label,
        item: rewardItem,
      });
    }

    if (calculation.configuredRewardSelectors?.length && Number(calculation.configuredRewardQuantity ?? 0) > 0) {
      const configuredRewards = await resolveConfiguredCollectionRewards({
        outletId: args.outletId,
        selectors: calculation.configuredRewardSelectors,
        quantity: Number(calculation.configuredRewardQuantity),
      });

      const rewardDiscountPercentage = Math.max(
        0,
        Math.min(100, Number(calculation.rewardDiscountPercentage ?? 100)),
      );
      let remainingDiscountCap = Math.max(
        0,
        promotionMaxDiscount(context.promotion.config) - baseDiscount,
      );
      let configuredRewardDiscount = 0;

      for (const reward of configuredRewards) {
        const matchingIndexes = args.baseItems
          .map((item, index) => ({ item, index }))
          .filter(
            ({ item }) =>
              String(item.itemId) === String(reward.itemId) &&
              item.variant.toLowerCase() === reward.variant.toLowerCase(),
          );

        const grossRewardBase = roundMoney(reward.unitPrice * reward.quantity);
        const desiredDiscount = roundMoney(grossRewardBase * (rewardDiscountPercentage / 100));
        const rewardDiscount = Math.min(desiredDiscount, remainingDiscountCap);
        const actualRewardDiscountPercentage = grossRewardBase > 0
          ? Math.max(0, Math.min(100, roundMoney((rewardDiscount / grossRewardBase) * 100)))
          : 0;
        remainingDiscountCap = Math.max(0, remainingDiscountCap - rewardDiscount);
        configuredRewardDiscount = roundMoney(configuredRewardDiscount + rewardDiscount);
        collectionDiscount = roundMoney(collectionDiscount + rewardDiscount);

        let existingRemaining = reward.quantity;
        for (const { item: sourceItem, index } of matchingIndexes) {
          if (existingRemaining <= 0) break;
          const alreadyAllocated = rewardAllocations.get(index) ?? 0;
          const available = Math.max(0, sourceItem.quantity - alreadyAllocated);
          const useQuantity = Math.min(existingRemaining, available);
          if (useQuantity <= 0) continue;

          rewardAllocations.set(index, alreadyAllocated + useQuantity);
          generatedRewards.push({
            source: "cart_unit",
            sourceKey: String(index),
            itemId: String(sourceItem.itemId),
            itemName: sourceItem.name,
            category: "",
            variant: sourceItem.variant,
            quantity: useQuantity,
            discountPercentage: actualRewardDiscountPercentage,
            originalUnitPrice: reward.unitPrice,
            collectionId: context.collectionId,
            promotionId: context.promotion.id,
            collectionName: context.collectionName,
            promotionName: context.promotion.name,
            label: calculation.label || context.promotion.label,
            item: {
              ...sourceItem,
              quantity: useQuantity,
              unitPrice: reward.unitPrice,
              itemTotal: lineTotal(sourceItem, useQuantity),
            },
          });
          existingRemaining -= useQuantity;
        }

        if (existingRemaining > 0) {
          generatedRewards.push({
            source: "configured_item",
            itemId: reward.itemId,
            itemName: reward.itemName,
            category: reward.category,
            imageUrl: reward.imageUrl,
            variant: reward.variant,
            quantity: existingRemaining,
            discountPercentage: actualRewardDiscountPercentage,
            originalUnitPrice: reward.unitPrice,
            collectionId: context.collectionId,
            promotionId: context.promotion.id,
            collectionName: context.collectionName,
            promotionName: context.promotion.name,
            label: calculation.label || context.promotion.label,
            item: {
              itemId: new mongoose.Types.ObjectId(reward.itemId),
              name: reward.itemName,
              variant: reward.variant,
              quantity: existingRemaining,
              unitPrice: reward.unitPrice,
              addons: [],
              itemTotal: roundMoney(reward.unitPrice * existingRemaining),
            },
          });
        }

      }

      const promotion = promotions[promotionIndex];
      if (promotion) promotion.discount = roundMoney(promotion.discount + configuredRewardDiscount);
    }

    if (!calculation.configuredRewardSelectors?.length && calculation.freeItemId && calculation.freeQuantity) {
      const rewardMenuItem = await MenuItem.findOne({
        _id: calculation.freeItemId,
        outletId: args.outletId,
        active: true,
      }).lean();
      if (!rewardMenuItem) {
        throw new Error(`Configured reward item "${calculation.freeItemId}" is not active in this outlet`);
      }
      const variant = chooseRewardVariant(rewardMenuItem, calculation.rewardVariant);
      const quantity = Math.max(1, Math.floor(calculation.freeQuantity));
      const maxDiscount = promotionMaxDiscount(context.promotion.config);
      const baseDiscount = Math.max(0, Number(calculation.discount) || 0);
      const remainingDiscountCap = Math.max(0, maxDiscount - baseDiscount);
      const rewardGross = roundMoney(Number(variant.price) * quantity);
      const rewardDiscount = Math.min(rewardGross, remainingDiscountCap);
      const actualRewardDiscountPercentage = rewardGross > 0
        ? Math.max(0, Math.min(100, roundMoney((rewardDiscount / rewardGross) * 100)))
        : 0;

      generatedRewards.push({
        source: "configured_item",
        itemId: String(rewardMenuItem._id),
        itemName: String(rewardMenuItem.name),
        category: String(rewardMenuItem.category ?? ""),
        imageUrl: rewardMenuItem.imageUrl,
        variant: String(variant.name),
        quantity,
        discountPercentage: actualRewardDiscountPercentage,
        originalUnitPrice: Number(variant.price),
        collectionId: context.collectionId,
        promotionId: context.promotion.id,
        collectionName: context.collectionName,
        promotionName: context.promotion.name,
        label: calculation.label || context.promotion.label,
        item: {
          itemId: new mongoose.Types.ObjectId(String(rewardMenuItem._id)),
          name: String(rewardMenuItem.name),
          variant: String(variant.name),
          quantity,
          unitPrice: Number(variant.price),
          addons: [],
          itemTotal: roundMoney(Number(variant.price) * quantity),
        },
      });
      collectionDiscount = roundMoney(collectionDiscount + rewardDiscount);
      const promotion = promotions[promotionIndex];
      if (promotion) promotion.discount = roundMoney(promotion.discount + rewardDiscount);
    }
  }

  // Client-provided reward metadata can be validated against server-generated rewards,
  // but the client never controls reward price, quantity, or eligibility.
  for (const rewardInput of args.rewardInputs ?? []) {
    if (rewardInput.promotional?.type !== "collection_reward") continue;
    const matchingQuantity = generatedRewards
      .filter(
        (reward) =>
          reward.collectionId === rewardInput.promotional?.collectionId &&
          reward.promotionId === rewardInput.promotional?.promotionId &&
          reward.itemName.toLowerCase() === rewardInput.itemName.trim().toLowerCase() &&
          reward.variant.toLowerCase() === rewardInput.variant.trim().toLowerCase(),
      )
      .reduce((sum, reward) => sum + reward.quantity, 0);
    if (matchingQuantity !== rewardInput.quantity) {
      throw new Error("Collection reward quantity is invalid");
    }
  }

  const paidItems = args.baseItems.flatMap((item, index) => {
    const rewardQuantity = rewardAllocations.get(index) ?? 0;
    const paidQuantity = item.quantity - rewardQuantity;
    if (paidQuantity <= 0) return [];
    return [{ ...item, quantity: paidQuantity, itemTotal: lineTotal(item, paidQuantity) }];
  });

  const rewardGross = roundMoney(
    generatedRewards.reduce((sum, reward) => sum + reward.item.itemTotal, 0),
  );
  const subtotal = roundMoney(
    paidItems.reduce((sum, item) => sum + item.itemTotal, 0) + rewardGross,
  );
  const total = roundMoney(
    Math.max(0, subtotal - collectionDiscount + Number(args.deliveryCharge || 0)),
  );

  return {
    items: [
      ...paidItems,
      ...generatedRewards.map((reward) => ({
        ...reward.item,
        promotionReward: {
          collectionId: reward.collectionId,
          promotionId: reward.promotionId,
          collectionName: reward.collectionName,
          promotionName: reward.promotionName,
          promotionType:
            args.contexts.find((context) => context.collectionId === reward.collectionId)?.promotion.type ?? "percentage",
          label: reward.label,
        },
      })),
    ],
    subtotal,
    collectionDiscount,
    rewardGross,
    discount: collectionDiscount,
    deliveryCharge: Number(args.deliveryCharge || 0),
    total,
    promotions,
    rewards: generatedRewards,
  };
};
