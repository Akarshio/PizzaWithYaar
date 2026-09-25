import mongoose from "mongoose";
import { MenuItem } from "../menu/menu.model.js";
import {
  calculateCollectionPromotion,
} from "./collection-promotion.engine.js";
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
  type: CollectionPromotionType;
  label: string;
  discount: number;
};

export type CollectionOrderReward = FeaturedCollectionRewardItem & {
  source: "cart_unit" | "configured_item";
  item: CollectionOrderBaseItem;
};

const roundMoney = (value: number) =>
  Math.round(Math.max(0, value) * 100) / 100;

const chooseRewardVariant = (
  menuItem: any,
  requestedVariant?: string,
) => {
  const variants = Array.isArray(menuItem?.variants)
    ? menuItem.variants.filter((variant: any) => Number(variant.price) >= 0)
    : [];

  if (variants.length === 0) {
    throw new Error(`Reward item "${menuItem?.name ?? "Unknown"}" has no active variants`);
  }

  if (requestedVariant?.trim()) {
    const match = variants.find(
      (variant: any) =>
        String(variant.name).toLowerCase() ===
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

const collectionLinesForContext = (
  items: CollectionOrderBaseItem[],
  context: CollectionContext,
): CollectionPricingLine[] =>
  items
    .filter((item) => context.productIds.has(String(item.itemId)))
    .map((item) => ({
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

export const applyFeaturedCollectionPricing = async (args: {
  outletId: string;
  baseItems: CollectionOrderBaseItem[];
  contexts: CollectionContext[];
  deliveryCharge: number;
  rewardInputs?: CollectionOrderInputReward[];
}) => {
  if (args.contexts.length === 0) {
    return null;
  }

  const promotions: CollectionOrderPromotion[] = [];
  const generatedRewards: CollectionOrderReward[] = [];
  let collectionDiscount = 0;
  let rewardGross = 0;
  let additionalRewardDiscount = 0;

  for (const context of args.contexts) {
    const lines = collectionLinesForContext(args.baseItems, context);
    if (lines.length === 0) continue;

    const calculation = calculateCollectionPromotion(
      context.promotion.type,
      context.promotion.config,
      lines,
    );

    const baseSubtotal = roundMoney(
      args.baseItems.reduce((sum, item) => sum + item.itemTotal, 0),
    );
    const discount = roundMoney(
      Math.min(
        Math.max(0, baseSubtotal - collectionDiscount),
        Math.max(0, Number(calculation.discount) || 0),
      ),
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
    });

    for (const rewardUnit of calculation.rewardUnits ?? []) {
      const sourceItem = args.baseItems.find(
        (item) =>
          String(item.itemId) === rewardUnit.itemId &&
          (!rewardUnit.variant ||
            item.variant.toLowerCase() === rewardUnit.variant.toLowerCase()),
      );

      if (!sourceItem) {
        throw new Error(
          `Featured Collection reward item "${rewardUnit.itemId}" is not present in the current order`,
        );
      }

      const quantity = Math.max(1, Math.floor(rewardUnit.quantity));
      const availableQuantity = sourceItem.quantity;
      if (quantity > availableQuantity) {
        throw new Error("Featured Collection reward quantity exceeds the cart quantity");
      }

      const rewardUnitPrice = Number(rewardUnit.unitPrice);
      const rewardGrossForLine = roundMoney(rewardUnitPrice * quantity);

      generatedRewards.push({
        source: "cart_unit",
        itemId: String(sourceItem.itemId),
        itemName: sourceItem.name,
        category: "",
        variant: sourceItem.variant,
        quantity,
        originalUnitPrice: rewardUnitPrice,
        collectionId: context.collectionId,
        promotionId: context.promotion.id,
        collectionName: context.collectionName,
        promotionName: context.promotion.name,
        label: calculation.label || context.promotion.label,
        item: {
          itemId: sourceItem.itemId,
          name: sourceItem.name,
          variant: sourceItem.variant,
          quantity,
          unitPrice: rewardUnitPrice,
          addons: [],
          itemTotal: rewardGrossForLine,
        },
      });

      rewardGross = roundMoney(rewardGross + rewardGrossForLine);
    }

    if (calculation.freeItemId && calculation.freeQuantity) {
      const rewardMenuItem = await MenuItem.findOne({
        _id: calculation.freeItemId,
        outletId: args.outletId,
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
      const quantity = Math.max(1, Math.floor(calculation.freeQuantity));
      const unitPrice = Number(variant.price);
      const itemTotal = roundMoney(unitPrice * quantity);

      generatedRewards.push({
        source: "configured_item",
        itemId: String(rewardMenuItem._id),
        itemName: String(rewardMenuItem.name),
        category: String(rewardMenuItem.category ?? ""),
        imageUrl: rewardMenuItem.imageUrl,
        variant: String(variant.name),
        quantity,
        originalUnitPrice: unitPrice,
        collectionId: context.collectionId,
        promotionId: context.promotion.id,
        collectionName: context.collectionName,
        promotionName: context.promotion.name,
        label: calculation.label || context.promotion.label,
        item: {
          itemId: rewardMenuItem._id,
          name: rewardMenuItem.name,
          variant: variant.name,
          quantity,
          unitPrice,
          addons: [],
          itemTotal,
        },
      });

      rewardGross = roundMoney(rewardGross + itemTotal);
      if (!calculation.rewardUnitsIncludedInDiscount) {
        additionalRewardDiscount = roundMoney(
          additionalRewardDiscount + itemTotal,
        );
      }
    }
  }

  // Validate any client-supplied reward metadata, but never trust the client
  // to calculate or price the reward. The server-generated rewards above are
  // authoritative and are always written into the order.
  for (const rewardInput of args.rewardInputs ?? []) {
    if (rewardInput.promotional?.type !== "collection_reward") continue;

    const match = generatedRewards.find(
      (reward) =>
        reward.collectionId === rewardInput.promotional?.collectionId &&
        reward.promotionId === rewardInput.promotional?.promotionId &&
        reward.itemName.toLowerCase() === rewardInput.itemName.trim().toLowerCase() &&
        reward.variant.toLowerCase() === rewardInput.variant.trim().toLowerCase(),
    );

    if (!match) {
      throw new Error(
        "Collection reward item is not valid for the current promotion",
      );
    }

    if (rewardInput.quantity !== match.quantity) {
      throw new Error(
        "Collection reward quantity is invalid",
      );
    }
  }

  const rewardUnitsByKey = new Map<string, number>();
  for (const reward of generatedRewards) {
    if (reward.source !== "cart_unit") continue;
    const key = `${String(reward.item.itemId)}::${reward.item.variant}`;
    rewardUnitsByKey.set(
      key,
      (rewardUnitsByKey.get(key) ?? 0) + reward.item.quantity,
    );
  }

  // Allocate generated free units across matching cart lines exactly once.
  // A cart can contain the same product/variant on multiple lines because
  // different add-ons produce different cart-line keys. A reward must never
  // be subtracted from every matching line independently.
  const remainingRewardUnitsByKey = new Map(
    rewardUnitsByKey,
  );

  const paidItems = args.baseItems.flatMap((item) => {
    const key = `${String(item.itemId)}::${item.variant}`;
    const availableRewardQuantity =
      remainingRewardUnitsByKey.get(key) ?? 0;

    if (availableRewardQuantity <= 0) {
      return [item];
    }

    const rewardQuantityForLine = Math.min(
      item.quantity,
      availableRewardQuantity,
    );

    remainingRewardUnitsByKey.set(
      key,
      availableRewardQuantity - rewardQuantityForLine,
    );

    const paidQuantity =
      item.quantity - rewardQuantityForLine;

    if (paidQuantity <= 0) {
      return [];
    }

    return [
      {
        ...item,
        quantity: paidQuantity,
        itemTotal: roundMoney(
          (item.unitPrice +
            item.addons.reduce(
              (sum, addon) =>
                sum + addon.price * addon.quantity,
              0,
            )) *
            paidQuantity,
        ),
      },
    ];
  });

  const subtotal = roundMoney(
    paidItems.reduce((sum, item) => sum + item.itemTotal, 0) + rewardGross,
  );
  const discount = roundMoney(
    collectionDiscount + additionalRewardDiscount,
  );
  const total = roundMoney(
    Math.max(0, subtotal - discount + Number(args.deliveryCharge || 0)),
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
          promotionType: args.contexts.find(
            (context) => context.collectionId === reward.collectionId,
          )?.promotion.type ?? "percentage",
          label: reward.label,
        },
      })),
    ],
    subtotal,
    collectionDiscount,
    rewardGross,
    discount,
    deliveryCharge: Number(args.deliveryCharge || 0),
    total,
    promotions,
    rewards: generatedRewards,
  };
};
