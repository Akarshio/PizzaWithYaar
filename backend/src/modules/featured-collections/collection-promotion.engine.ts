import type {
  CollectionPricingLine,
  CollectionPromotionCalculation,
  CollectionPromotionConfig,
  CollectionPromotionType,
} from "./featured-collection.types.js";

const roundMoney = (value: number) =>
  Math.round(Math.max(0, value) * 100) / 100;

const positiveNumber = (value: unknown, fallback = 0) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
};

const clampPercent = (value: unknown) =>
  Math.min(100, Math.max(0, Number(value) || 0));

const ordinal = (value: number) => {
  const mod100 = value % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${value}th`;

  switch (value % 10) {
    case 1:
      return `${value}st`;
    case 2:
      return `${value}nd`;
    case 3:
      return `${value}rd`;
    default:
      return `${value}th`;
  }
};

const collectionSubtotal = (lines: CollectionPricingLine[]) =>
  roundMoney(lines.reduce((sum, line) => sum + line.itemTotal, 0));

const buildUnits = (lines: CollectionPricingLine[]) => {
  const units: {
    lineIndex: number;
    itemId: string;
    variant?: string;
    unitPrice: number;
  }[] = [];

  lines.forEach((line, lineIndex) => {
    for (let quantityIndex = 0; quantityIndex < line.quantity; quantityIndex += 1) {
      units.push({
        lineIndex,
        itemId: String(line.itemId),
        variant: line.variant,
        unitPrice: Math.max(0, Number(line.unitPrice) || 0),
      });
    }
  });

  return units;
};

const rewardUnitsForCount = (
  lines: CollectionPricingLine[],
  count: number,
) => {
  if (count <= 0) return [];

  const units = buildUnits(lines)
    .sort((a, b) => a.unitPrice - b.unitPrice)
    .slice(0, count);

  const grouped = new Map<string, {
    itemId: string;
    variant?: string;
    quantity: number;
    unitPrice: number;
  }>();

  for (const unit of units) {
    const key = `${unit.itemId}::${unit.variant ?? ""}`;
    const current = grouped.get(key);
    if (current) {
      current.quantity += 1;
    } else {
      grouped.set(key, {
        itemId: unit.itemId,
        variant: unit.variant,
        quantity: 1,
        unitPrice: unit.unitPrice,
      });
    }
  }

  return Array.from(grouped.values());
};

const cheapestUnitsDiscount = (
  lines: CollectionPricingLine[],
  count: number,
  percentage = 100,
) => {
  if (count <= 0) return 0;

  const units = buildUnits(lines)
    .sort((a, b) => a.unitPrice - b.unitPrice)
    .slice(0, count);

  const discount = units.reduce(
    (sum, unit) => sum + unit.unitPrice * (percentage / 100),
    0,
  );

  return roundMoney(Math.min(collectionSubtotal(lines), discount));
};

const bundleDiscount = (
  lines: CollectionPricingLine[],
  bundleQuantity: number,
  fixedPrice: number,
) => {
  if (bundleQuantity < 1 || fixedPrice < 0) return 0;

  const units = buildUnits(lines).sort((a, b) => b.unitPrice - a.unitPrice);
  if (units.length < bundleQuantity) return 0;

  const bundleCount = Math.floor(units.length / bundleQuantity);
  let discount = 0;

  for (let bundleIndex = 0; bundleIndex < bundleCount; bundleIndex += 1) {
    const start = bundleIndex * bundleQuantity;
    const bundle = units.slice(start, start + bundleQuantity);
    const original = bundle.reduce((sum, unit) => sum + unit.unitPrice, 0);
    discount += Math.max(0, original - fixedPrice);
  }

  return roundMoney(Math.min(collectionSubtotal(lines), discount));
};

const tierDiscount = (
  type: "percentage" | "flat",
  tiers: NonNullable<CollectionPromotionConfig["tiers"]>,
  basis: number,
) => {
  const sorted = [...tiers]
    .filter((tier) => Number(tier.threshold) >= 0)
    .sort((a, b) => Number(a.threshold) - Number(b.threshold));

  let selected: (typeof sorted)[number] | undefined;
  for (const tier of sorted) {
    if (basis >= Number(tier.threshold)) selected = tier;
  }

  if (!selected) {
    return {
      discount: 0,
      appliedTier: undefined,
      freeItemId: undefined,
      freeQuantity: undefined,
      rewardVariant: undefined,
    };
  }

  const discountType = selected.discountType || type;
  const value = Number(selected.discountValue || 0);
  const discount =
    discountType === "percentage"
      ? basis * (clampPercent(value) / 100)
      : Math.max(0, value);

  return {
    discount: roundMoney(Math.min(basis, discount)),
    appliedTier: Number(selected.threshold),
    freeItemId: selected.freeItemId,
    freeQuantity: selected.freeQuantity,
    rewardVariant: selected.rewardVariant,
  };
};

export const calculateCollectionPromotion = (
  type: CollectionPromotionType,
  config: CollectionPromotionConfig,
  lines: CollectionPricingLine[],
): CollectionPromotionCalculation => {
  const subtotal = collectionSubtotal(lines);
  if (subtotal <= 0 || lines.length === 0) {
    return { discount: 0, label: "" };
  }

  switch (type) {
    case "percentage": {
      const discount = roundMoney(
        subtotal * (clampPercent(config.discountValue) / 100),
      );
      return {
        discount,
        label: `${clampPercent(config.discountValue)}% OFF`,
      };
    }

    case "flat": {
      const discount = roundMoney(
        Math.min(subtotal, positiveNumber(config.discountValue)),
      );
      return {
        discount,
        label: `₹${Math.round(discount)} OFF`,
      };
    }

    case "quantity_percentage": {
      const minimum = Math.max(
        1,
        Math.floor(positiveNumber(config.minQuantity, 2)),
      );
      const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
      if (quantity < minimum) {
        return { discount: 0, label: `Buy ${minimum}+ for offer` };
      }
      const discount = roundMoney(
        subtotal * (clampPercent(config.discountValue) / 100),
      );
      return {
        discount,
        label: `${clampPercent(config.discountValue)}% OFF at ${minimum}+ items`,
      };
    }

    case "quantity_flat": {
      const minimum = Math.max(
        1,
        Math.floor(positiveNumber(config.minQuantity, 2)),
      );
      const quantity = lines.reduce((sum, line) => sum + line.quantity, 0);
      if (quantity < minimum) {
        return { discount: 0, label: `Buy ${minimum}+ for offer` };
      }
      const discount = roundMoney(
        Math.min(subtotal, positiveNumber(config.discountValue)),
      );
      return {
        discount,
        label: `₹${Math.round(discount)} OFF at ${minimum}+ items`,
      };
    }

    case "bogo": {
      const freeUnits = Math.floor(buildUnits(lines).length / 2);
      const discount = cheapestUnitsDiscount(lines, freeUnits);
      return {
        discount,
        label: "Buy 1 Get 1 Free",
        rewardUnits: rewardUnitsForCount(lines, freeUnits),
        rewardUnitsIncludedInDiscount: true,
      };
    }

    case "buy_x_get_y_free": {
      const buyQuantity = Math.max(
        1,
        Math.floor(positiveNumber(config.buyQuantity, 1)),
      );
      const getQuantity = Math.max(
        1,
        Math.floor(positiveNumber(config.getQuantity, 1)),
      );
      const cycle = buyQuantity + getQuantity;
      const totalUnits = buildUnits(lines).length;
      const freeUnits = Math.floor(totalUnits / cycle) * getQuantity;
      const discount = cheapestUnitsDiscount(lines, freeUnits);
      return {
        discount,
        label: `Buy ${buyQuantity} Get ${getQuantity} Free`,
        rewardUnits: rewardUnitsForCount(lines, freeUnits),
        rewardUnitsIncludedInDiscount: true,
      };
    }

    case "buy_x_get_y_discount": {
      const buyQuantity = Math.max(
        1,
        Math.floor(positiveNumber(config.buyQuantity, 1)),
      );
      const getQuantity = Math.max(
        1,
        Math.floor(positiveNumber(config.getQuantity, 1)),
      );
      const percent = clampPercent(config.getDiscountPercentage);
      const cycle = buyQuantity + getQuantity;
      const totalUnits = buildUnits(lines).length;
      const discountedUnits = Math.floor(totalUnits / cycle) * getQuantity;
      const discount = cheapestUnitsDiscount(
        lines,
        discountedUnits,
        percent,
      );
      return {
        discount,
        label: `Buy ${buyQuantity} Get ${getQuantity} at ${percent}% OFF`,
      };
    }

    case "second_item_percentage": {
      const percent = clampPercent(config.discountValue);
      const pairs = Math.floor(buildUnits(lines).length / 2);
      const discount = cheapestUnitsDiscount(lines, pairs, percent);
      return {
        discount,
        label: `2nd item ${percent}% OFF`,
      };
    }

    case "nth_item_free": {
      const nth = Math.max(2, Math.floor(positiveNumber(config.nth, 2)));
      const freeUnits = Math.floor(buildUnits(lines).length / nth);
      const discount = cheapestUnitsDiscount(lines, freeUnits);
      return {
        discount,
        label: `Every ${ordinal(nth)} item FREE`,
        rewardUnits: rewardUnitsForCount(lines, freeUnits),
        rewardUnitsIncludedInDiscount: true,
      };
    }

    case "nth_item_percentage": {
      const nth = Math.max(2, Math.floor(positiveNumber(config.nth, 2)));
      const percent = clampPercent(config.discountValue);
      const discountedUnits = Math.floor(buildUnits(lines).length / nth);
      const discount = cheapestUnitsDiscount(lines, discountedUnits, percent);
      return {
        discount,
        label: `Every ${ordinal(nth)} item ${percent}% OFF`,
      };
    }

    case "fixed_combo_price":
    case "mix_match_fixed_price":
    case "any_x_fixed_price": {
      const bundleQuantity = Math.max(
        1,
        Math.floor(positiveNumber(config.bundleQuantity, 2)),
      );
      const fixedPrice = Math.max(0, Number(config.fixedPrice || 0));
      const discount = bundleDiscount(lines, bundleQuantity, fixedPrice);
      return {
        discount,
        label: `${bundleQuantity} for ₹${Math.round(fixedPrice)}`,
      };
    }

    case "free_addon": {
      const addonIds = new Set((config.addonIds ?? []).map(String));
      let discount = 0;
      for (const line of lines) {
        for (const addon of line.addons ?? []) {
          if (addonIds.has(String(addon.addonId))) {
            discount += Math.max(0, addon.price) * Math.max(1, addon.quantity);
          }
        }
      }
      discount = roundMoney(Math.min(subtotal, discount));
      return { discount, label: "Free add-on" };
    }

    case "discounted_addon": {
      const addonIds = new Set((config.addonIds ?? []).map(String));
      const percent = clampPercent(
        config.addonDiscountPercentage ?? config.discountValue,
      );
      let discount = 0;
      for (const line of lines) {
        for (const addon of line.addons ?? []) {
          if (addonIds.has(String(addon.addonId))) {
            discount +=
              Math.max(0, addon.price) *
              Math.max(1, addon.quantity) *
              (percent / 100);
          }
        }
      }
      discount = roundMoney(Math.min(subtotal, discount));
      return { discount, label: `Add-on ${percent}% OFF` };
    }

    case "spend_threshold_flat": {
      const threshold = positiveNumber(config.thresholdAmount);
      if (subtotal < threshold) {
        return {
          discount: 0,
          label: `Spend ₹${Math.round(threshold)} to unlock`,
        };
      }
      const discount = roundMoney(
        Math.min(subtotal, positiveNumber(config.discountValue)),
      );
      return {
        discount,
        label: `Spend ₹${Math.round(threshold)} → ₹${Math.round(discount)} OFF`,
      };
    }

    case "spend_threshold_percentage": {
      const threshold = positiveNumber(config.thresholdAmount);
      if (subtotal < threshold) {
        return {
          discount: 0,
          label: `Spend ₹${Math.round(threshold)} to unlock`,
        };
      }
      const percent = clampPercent(config.discountValue);
      const discount = roundMoney(subtotal * (percent / 100));
      return {
        discount,
        label: `Spend ₹${Math.round(threshold)} → ${percent}% OFF`,
      };
    }

    case "spend_threshold_free_item": {
      const threshold = positiveNumber(config.thresholdAmount);
      if (subtotal < threshold) {
        return {
          discount: 0,
          label: `Spend ₹${Math.round(threshold)} to unlock`,
        };
      }
      return {
        discount: 0,
        label: `Spend ₹${Math.round(threshold)} → Free item`,
        freeItemId: config.rewardItemId,
        freeQuantity: Math.max(
          1,
          Math.floor(positiveNumber(config.rewardQuantity, 1)),
        ),
        rewardVariant: config.rewardVariant,
      };
    }

    case "tiered_percentage": {
      const result = tierDiscount("percentage", config.tiers ?? [], subtotal);
      return {
        discount: result.discount,
        label: result.appliedTier
          ? `Tier ₹${Math.round(result.appliedTier)} → ${Math.round(result.discount)} OFF`
          : "Tiered offer",
        appliedTier: result.appliedTier,
        freeItemId: result.freeItemId,
        freeQuantity: result.freeQuantity,
        rewardVariant: result.rewardVariant,
      };
    }

    case "tiered_flat": {
      const result = tierDiscount("flat", config.tiers ?? [], subtotal);
      return {
        discount: result.discount,
        label: result.appliedTier
          ? `Tier ₹${Math.round(result.appliedTier)} → ₹${Math.round(result.discount)} OFF`
          : "Tiered offer",
        appliedTier: result.appliedTier,
        freeItemId: result.freeItemId,
        freeQuantity: result.freeQuantity,
        rewardVariant: result.rewardVariant,
      };
    }

    default:
      return { discount: 0, label: "" };
  }
};

export { roundMoney };
