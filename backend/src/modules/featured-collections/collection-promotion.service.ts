import mongoose from "mongoose";
import { MenuItem } from "../menu/menu.model.js";
import type { CollectionPromotionItemSelector } from "./featured-collection.types.js";

export type ResolvedCollectionPromotionReward = {
  itemId: string;
  itemName: string;
  category: string;
  imageUrl?: string;
  variant: string;
  quantity: number;
  unitPrice: number;
  menuItem: any;
};

const selectorVariantNames = (selector: CollectionPromotionItemSelector) =>
  new Set(
    (Array.isArray(selector.variants) ? selector.variants : [])
      .filter(Boolean)
      .map((value) => String(value).trim().toLowerCase()),
  );

/**
 * Resolves configured reward selectors to concrete active menu variants.
 * Empty `variants` means all active variants. We choose the lowest-priced
 * eligible variant first so a reward is deterministic and cannot silently
 * choose a higher-priced variant than the Admin configured.
 */
export const resolveConfiguredCollectionRewards = async (args: {
  outletId: string;
  selectors: CollectionPromotionItemSelector[];
  quantity: number;
}): Promise<ResolvedCollectionPromotionReward[]> => {
  const requestedQuantity = Math.max(0, Math.floor(Number(args.quantity) || 0));
  if (
    requestedQuantity <= 0 ||
    !Array.isArray(args.selectors) ||
    args.selectors.length === 0
  ) {
    return [];
  }

  const candidates: Array<
    Omit<ResolvedCollectionPromotionReward, "quantity">
  > = [];
  const seen = new Set<string>();

  for (const selector of args.selectors) {
    if (!selector?.itemId || !mongoose.isValidObjectId(selector.itemId)) {
      throw new Error(
        "Featured Collection promotion contains an invalid reward product",
      );
    }

    const menuItem = await MenuItem.findOne({
      _id: selector.itemId,
      outletId: args.outletId,
      active: true,
    }).lean();

    if (!menuItem) {
      throw new Error(
        `Configured reward item "${selector.itemId}" is not active in this outlet`,
      );
    }

    const wantedVariants = selectorVariantNames(selector);
    const variants = (Array.isArray((menuItem as any).variants)
      ? (menuItem as any).variants
      : []
    )
      .filter((variant: any) => variant?.active !== false && Number(variant?.price) >= 0)
      .filter(
        (variant: any) =>
          wantedVariants.size === 0 ||
          wantedVariants.has(
            String(variant?.name ?? "").trim().toLowerCase(),
          ),
      )
      .sort((a: any, b: any) => Number(a.price) - Number(b.price));

    if (variants.length === 0) {
      throw new Error(
        `Configured reward item "${menuItem.name}" has no eligible reward variant`,
      );
    }

    for (const variant of variants) {
      const key = `${String(menuItem._id)}::${String(variant.name).toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      candidates.push({
        itemId: String(menuItem._id),
        itemName: String(menuItem.name),
        category: String(menuItem.category ?? ""),
        imageUrl: menuItem.imageUrl,
        variant: String(variant.name),
        unitPrice: Number(variant.price),
        menuItem,
      });
    }
  }

  if (candidates.length === 0) return [];

  const allocations = new Map<string, ResolvedCollectionPromotionReward>();
  for (let index = 0; index < requestedQuantity; index += 1) {
    const candidate = candidates[index % candidates.length];
    const key = `${candidate.itemId}::${candidate.variant.toLowerCase()}`;
    const existing = allocations.get(key);
    if (existing) {
      existing.quantity += 1;
    } else {
      allocations.set(key, {
        ...candidate,
        quantity: 1,
      });
    }
  }

  return Array.from(allocations.values());
};
