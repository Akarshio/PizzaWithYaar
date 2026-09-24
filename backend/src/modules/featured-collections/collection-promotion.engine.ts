import type {
  CollectionPricingLine,
  CollectionPromotionCalculation,
  CollectionPromotionConfig,
  CollectionPromotionItemSelector,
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

type PromotionUnit = {
  lineIndex: number;
  quantityIndex: number;
  itemId: string;
  variant?: string;
  unitPrice: number;
};

const unitKey = (unit: PromotionUnit) =>
  `${unit.lineIndex}:${unit.quantityIndex}`;

const collectionSubtotal = (lines: CollectionPricingLine[]) =>
  roundMoney(lines.reduce((sum, line) => sum + line.itemTotal, 0));

const selectorMatches = (
  itemId: string,
  variant: string | undefined,
  selector: CollectionPromotionItemSelector,
) => {
  if (String(selector.itemId) !== String(itemId)) return false;
  const variants = Array.isArray(selector.variants)
    ? selector.variants.filter((value) => String(value).trim())
    : [];
  if (variants.length === 0) return true;
  return variants.some(
    (value) =>
      String(value).trim().toLowerCase() ===
      String(variant ?? "").trim().toLowerCase(),
  );
};

const lineMatchesSelectors = (
  line: CollectionPricingLine,
  selectors?: CollectionPromotionItemSelector[],
) => {
  if (!Array.isArray(selectors) || selectors.length === 0) return true;
  return selectors.some((selector) =>
    selectorMatches(String(line.itemId), line.variant, selector),
  );
};

const scopedLines = (
  lines: CollectionPricingLine[],
  selectors?: CollectionPromotionItemSelector[],
) => lines.filter((line) => lineMatchesSelectors(line, selectors));

const buildUnits = (
  lines: CollectionPricingLine[],
  selectors?: CollectionPromotionItemSelector[],
) => {
  const units: PromotionUnit[] = [];

  lines.forEach((line, lineIndex) => {
    if (!lineMatchesSelectors(line, selectors)) return;

    for (
      let quantityIndex = 0;
      quantityIndex < line.quantity;
      quantityIndex += 1
    ) {
      units.push({
        lineIndex,
        quantityIndex,
        itemId: String(line.itemId),
        variant: line.variant,
        unitPrice: Math.max(0, Number(line.unitPrice) || 0),
      });
    }
  });

  return units;
};

const rewardUnitsFromUnits = (units: PromotionUnit[], count: number) => {
  if (count <= 0) return [];

  const selected = [...units]
    .sort((a, b) => a.unitPrice - b.unitPrice)
    .slice(0, count);

  const grouped = new Map<
    string,
    {
      itemId: string;
      variant?: string;
      quantity: number;
      unitPrice: number;
    }
  >();

  for (const unit of selected) {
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
  units: PromotionUnit[],
  count: number,
  percentage = 100,
) => {
  if (count <= 0 || units.length === 0) return 0;
  const selected = [...units]
    .sort((a, b) => a.unitPrice - b.unitPrice)
    .slice(0, count);
  return roundMoney(
    selected.reduce(
      (sum, unit) => sum + unit.unitPrice * (percentage / 100),
      0,
    ),
  );
};

const takeUnits = (
  units: PromotionUnit[],
  selectors: CollectionPromotionItemSelector[] | undefined,
  count: number,
  direction: "asc" | "desc",
  usedKeys = new Set<string>(),
) => {
  if (count <= 0) return [];
  return [...units]
    .filter((unit) => !usedKeys.has(unitKey(unit)))
    .filter((unit) =>
      Array.isArray(selectors) && selectors.length > 0
        ? selectors.some((selector) =>
            selectorMatches(unit.itemId, unit.variant, selector),
          )
        : true,
    )
    .sort((a, b) =>
      direction === "asc" ? a.unitPrice - b.unitPrice : b.unitPrice - a.unitPrice,
    )
    .slice(0, count);
};

const calculateMaxApplications = (
  naturalApplications: number,
  config: CollectionPromotionConfig,
) => {
  const configured = Number(config.maxApplicationsPerOrder ?? 0);
  if (!Number.isFinite(configured) || configured <= 0) return naturalApplications;
  return Math.min(naturalApplications, Math.floor(configured));
};

const applyDiscountCap = (
  discount: number,
  basis: number,
  config: CollectionPromotionConfig,
) => {
  const cap = Number(config.maxDiscountAmount ?? 0);
  const boundedCap = Number.isFinite(cap) && cap > 0 ? cap : basis;
  return roundMoney(Math.min(basis, boundedCap, Math.max(0, discount)));
};

const thresholdBasisAmount = (
  type: CollectionPromotionType,
  config: CollectionPromotionConfig,
  allLines: CollectionPricingLine[],
  eligibleLines: CollectionPricingLine[],
) => {
  if (
    type !== "spend_threshold_flat" &&
    type !== "spend_threshold_percentage" &&
    type !== "spend_threshold_free_item" &&
    type !== "tiered_percentage" &&
    type !== "tiered_flat"
  ) {
    return collectionSubtotal(eligibleLines);
  }

  return config.thresholdBasis === "eligible"
    ? collectionSubtotal(eligibleLines)
    : collectionSubtotal(allLines);
};

const getBuyGetSelection = (
  lines: CollectionPricingLine[],
  buySelectors: CollectionPromotionItemSelector[] | undefined,
  getSelectors: CollectionPromotionItemSelector[] | undefined,
  buyQuantity: number,
  getQuantity: number,
  config: CollectionPromotionConfig,
) => {
  const allUnits = buildUnits(lines);
  const buyPool = takeUnits(allUnits, buySelectors, allUnits.length, "desc");
  const getPool = takeUnits(allUnits, getSelectors, allUnits.length, "asc");

  const naturalApplications = Math.floor(buyPool.length / buyQuantity);
  let applications = calculateMaxApplications(naturalApplications, config);
  const selectedBuy: PromotionUnit[] = [];
  const selectedGet: PromotionUnit[] = [];

  for (let index = 0; index < applications; index += 1) {
    const used = new Set(
      [...selectedBuy, ...selectedGet].map(unitKey),
    );
    const buy = takeUnits(
      buyPool,
      undefined,
      buyQuantity,
      "desc",
      used,
    );
    if (buy.length < buyQuantity) {
      applications = index;
      break;
    }

    const nextUsed = new Set([...used, ...buy.map(unitKey)]);
    const get = takeUnits(
      getPool,
      undefined,
      getQuantity,
      "asc",
      nextUsed,
    );
    if (get.length < getQuantity) {
      applications = index;
      break;
    }

    selectedBuy.push(...buy);
    selectedGet.push(...get);
  }

  return {
    applications,
    buyUnits: selectedBuy,
    getUnits: selectedGet,
  };
};

const fixedComboDiscount = (
  lines: CollectionPricingLine[],
  config: CollectionPromotionConfig,
) => {
  const fixedPrice = Math.max(0, Number(config.fixedPrice ?? 0));
  const bundleQuantity = Math.max(
    1,
    Math.floor(positiveNumber(config.bundleQuantity, 2)),
  );
  const pool = buildUnits(lines, config.eligibleItems);
  const maxApps = config.maxApplicationsPerOrder;

  if (Array.isArray(config.bundleItems) && config.bundleItems.length > 0) {
    if (config.bundleItems.length !== bundleQuantity) {
      return { discount: 0, bundles: 0 };
    }

    let available = [...pool];
    let bundles = 0;
    let discount = 0;
    const maxBundleCount =
      Number.isFinite(Number(maxApps)) && Number(maxApps) > 0
        ? Math.floor(Number(maxApps))
        : Number.MAX_SAFE_INTEGER;

    while (bundles < maxBundleCount) {
      const selected: PromotionUnit[] = [];
      for (const selector of config.bundleItems) {
        const index = available
          .map((unit, unitIndex) => ({ unit, unitIndex }))
          .filter(({ unit }) =>
            selectorMatches(unit.itemId, unit.variant, selector),
          )
          .sort((a, b) => b.unit.unitPrice - a.unit.unitPrice)[0]?.unitIndex;

        if (index === undefined) {
          return {
            discount: roundMoney(discount),
            bundles,
          };
        }

        const [picked] = available.splice(index, 1);
        selected.push(picked);
      }

      const original = selected.reduce((sum, unit) => sum + unit.unitPrice, 0);
      discount += Math.max(0, original - fixedPrice);
      bundles += 1;
    }

    return { discount: roundMoney(discount), bundles };
  }

  const sorted = [...pool].sort((a, b) => b.unitPrice - a.unitPrice);
  const natural = Math.floor(sorted.length / bundleQuantity);
  const bundles = calculateMaxApplications(natural, config);
  let discount = 0;

  for (let bundleIndex = 0; bundleIndex < bundles; bundleIndex += 1) {
    const start = bundleIndex * bundleQuantity;
    const bundle = sorted.slice(start, start + bundleQuantity);
    const original = bundle.reduce((sum, unit) => sum + unit.unitPrice, 0);
    discount += Math.max(0, original - fixedPrice);
  }

  return { discount: roundMoney(discount), bundles };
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
  const allSubtotal = collectionSubtotal(lines);
  if (allSubtotal <= 0 || lines.length === 0) {
    return { discount: 0, label: "" };
  }

  const eligibleLines = scopedLines(lines, config.eligibleItems);
  const eligibleSubtotal = collectionSubtotal(eligibleLines);
  if (eligibleLines.length === 0 && type !== "spend_threshold_free_item") {
    return { discount: 0, label: "" };
  }

  switch (type) {
    case "percentage": {
      const discount = applyDiscountCap(
        eligibleSubtotal * (clampPercent(config.discountValue) / 100),
        eligibleSubtotal,
        config,
      );
      return { discount, label: `${clampPercent(config.discountValue)}% OFF` };
    }

    case "flat": {
      const discount = applyDiscountCap(
        Math.min(eligibleSubtotal, positiveNumber(config.discountValue)),
        eligibleSubtotal,
        config,
      );
      return { discount, label: `₹${Math.round(discount)} OFF` };
    }

    case "quantity_percentage": {
      const minimum = Math.max(1, Math.floor(positiveNumber(config.minQuantity, 2)));
      const quantity = eligibleLines.reduce((sum, line) => sum + line.quantity, 0);
      if (quantity < minimum) return { discount: 0, label: `Buy ${minimum}+ for offer` };
      const discount = applyDiscountCap(
        eligibleSubtotal * (clampPercent(config.discountValue) / 100),
        eligibleSubtotal,
        config,
      );
      return { discount, label: `${clampPercent(config.discountValue)}% OFF at ${minimum}+ items` };
    }

    case "quantity_flat": {
      const minimum = Math.max(1, Math.floor(positiveNumber(config.minQuantity, 2)));
      const quantity = eligibleLines.reduce((sum, line) => sum + line.quantity, 0);
      if (quantity < minimum) return { discount: 0, label: `Buy ${minimum}+ for offer` };
      const discount = applyDiscountCap(
        Math.min(eligibleSubtotal, positiveNumber(config.discountValue)),
        eligibleSubtotal,
        config,
      );
      return { discount, label: `₹${Math.round(discount)} OFF at ${minimum}+ items` };
    }

    case "bogo": {
      const units = buildUnits(eligibleLines);
      const applications = calculateMaxApplications(
        Math.floor(units.length / 2),
        config,
      );
      const freeUnits = applications;
      const discount = applyDiscountCap(
        cheapestUnitsDiscount(units, freeUnits),
        eligibleSubtotal,
        config,
      );
      return {
        discount,
        label: "Buy 1 Get 1 Free",
        rewardUnits: rewardUnitsFromUnits(units, freeUnits),
        rewardUnitsIncludedInDiscount: true,
      };
    }

    case "buy_x_get_y_free":
    case "buy_x_get_y_discount": {
      const buyQuantity = Math.max(1, Math.floor(positiveNumber(config.buyQuantity, 1)));
      const getQuantity = Math.max(1, Math.floor(positiveNumber(config.getQuantity, 1)));
      const percent = clampPercent(config.getDiscountPercentage);
      const selection = getBuyGetSelection(
        lines,
        config.buyItems ?? config.eligibleItems,
        config.getItems ?? config.eligibleItems,
        buyQuantity,
        getQuantity,
        config,
      );
      const discount = applyDiscountCap(
        cheapestUnitsDiscount(
          selection.getUnits,
          selection.getUnits.length,
          type === "buy_x_get_y_free" ? 100 : percent,
        ),
        allSubtotal,
        config,
      );
      return {
        discount,
        label:
          type === "buy_x_get_y_free"
            ? `Buy ${buyQuantity} Get ${getQuantity} Free`
            : `Buy ${buyQuantity} Get ${getQuantity} at ${percent}% OFF`,
        rewardUnits:
          type === "buy_x_get_y_free"
            ? rewardUnitsFromUnits(selection.getUnits, selection.getUnits.length)
            : undefined,
        rewardUnitsIncludedInDiscount: type === "buy_x_get_y_free" ? true : undefined,
      };
    }

    case "second_item_percentage": {
      const percent = clampPercent(config.discountValue);
      const units = buildUnits(eligibleLines);
      const pairs = calculateMaxApplications(Math.floor(units.length / 2), config);
      const discount = applyDiscountCap(
        cheapestUnitsDiscount(units, pairs, percent),
        eligibleSubtotal,
        config,
      );
      return { discount, label: `2nd item ${percent}% OFF` };
    }

    case "nth_item_free": {
      const nth = Math.max(2, Math.floor(positiveNumber(config.nth, 2)));
      const units = buildUnits(eligibleLines);
      const freeUnits = calculateMaxApplications(Math.floor(units.length / nth), config);
      const discount = applyDiscountCap(
        cheapestUnitsDiscount(units, freeUnits),
        eligibleSubtotal,
        config,
      );
      return {
        discount,
        label: `Every ${ordinal(nth)} item FREE`,
        rewardUnits: rewardUnitsFromUnits(units, freeUnits),
        rewardUnitsIncludedInDiscount: true,
      };
    }

    case "nth_item_percentage": {
      const nth = Math.max(2, Math.floor(positiveNumber(config.nth, 2)));
      const percent = clampPercent(config.discountValue);
      const units = buildUnits(eligibleLines);
      const discountedUnits = calculateMaxApplications(
        Math.floor(units.length / nth),
        config,
      );
      const discount = applyDiscountCap(
        cheapestUnitsDiscount(units, discountedUnits, percent),
        eligibleSubtotal,
        config,
      );
      return { discount, label: `Every ${ordinal(nth)} item ${percent}% OFF` };
    }

    case "fixed_combo_price":
    case "mix_match_fixed_price":
    case "any_x_fixed_price": {
      const result = fixedComboDiscount(eligibleLines, {
        ...config,
        bundleItems:
          type === "fixed_combo_price"
            ? config.bundleItems
            : undefined,
      });
      const discount = applyDiscountCap(result.discount, eligibleSubtotal, config);
      const bundleQuantity = Math.max(1, Math.floor(positiveNumber(config.bundleQuantity, 2)));
      const fixedPrice = Math.max(0, Number(config.fixedPrice ?? 0));
      return {
        discount,
        label: `${bundleQuantity} for ₹${Math.round(fixedPrice)}`,
      };
    }

    case "free_addon": {
      const addonIds = new Set((config.addonIds ?? []).map(String));
      let discount = 0;
      for (const line of eligibleLines) {
        for (const addon of line.addons ?? []) {
          if (addonIds.has(String(addon.addonId))) {
            discount += Math.max(0, addon.price) * Math.max(1, addon.quantity);
          }
        }
      }
      discount = applyDiscountCap(discount, eligibleSubtotal, config);
      return { discount, label: "Free add-on" };
    }

    case "discounted_addon": {
      const addonIds = new Set((config.addonIds ?? []).map(String));
      const percent = clampPercent(
        config.addonDiscountPercentage ?? config.discountValue,
      );
      let discount = 0;
      for (const line of eligibleLines) {
        for (const addon of line.addons ?? []) {
          if (addonIds.has(String(addon.addonId))) {
            discount +=
              Math.max(0, addon.price) *
              Math.max(1, addon.quantity) *
              (percent / 100);
          }
        }
      }
      discount = applyDiscountCap(discount, eligibleSubtotal, config);
      return { discount, label: `Add-on ${percent}% OFF` };
    }

    case "spend_threshold_flat": {
      const thresholdBasis = thresholdBasisAmount(
        type,
        config,
        lines,
        eligibleLines,
      );
      const threshold = positiveNumber(config.thresholdAmount);
      if (thresholdBasis < threshold) {
        return { discount: 0, label: `Spend ₹${Math.round(threshold)} to unlock` };
      }
      const discount = applyDiscountCap(
        Math.min(eligibleSubtotal, positiveNumber(config.discountValue)),
        eligibleSubtotal,
        config,
      );
      return {
        discount,
        label: `Spend ₹${Math.round(threshold)} → ₹${Math.round(discount)} OFF`,
      };
    }

    case "spend_threshold_percentage": {
      const thresholdBasis = thresholdBasisAmount(
        type,
        config,
        lines,
        eligibleLines,
      );
      const threshold = positiveNumber(config.thresholdAmount);
      if (thresholdBasis < threshold) {
        return { discount: 0, label: `Spend ₹${Math.round(threshold)} to unlock` };
      }
      const percent = clampPercent(config.discountValue);
      const discount = applyDiscountCap(
        eligibleSubtotal * (percent / 100),
        eligibleSubtotal,
        config,
      );
      return {
        discount,
        label: `Spend ₹${Math.round(threshold)} → ${percent}% OFF`,
      };
    }

    case "spend_threshold_free_item": {
      const thresholdBasis = thresholdBasisAmount(
        type,
        config,
        lines,
        eligibleLines,
      );
      const threshold = positiveNumber(config.thresholdAmount);
      if (thresholdBasis < threshold) {
        return { discount: 0, label: `Spend ₹${Math.round(threshold)} to unlock` };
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
      const basis = thresholdBasisAmount(type, config, lines, eligibleLines);
      const result = tierDiscount("percentage", config.tiers ?? [], basis);
      const discount = applyDiscountCap(result.discount, eligibleSubtotal, config);
      return {
        discount,
        label: result.appliedTier
          ? `Tier ₹${Math.round(result.appliedTier)} → ${Math.round(discount)} OFF`
          : "Tiered offer",
        appliedTier: result.appliedTier,
        freeItemId: result.freeItemId,
        freeQuantity: result.freeQuantity,
        rewardVariant: result.rewardVariant,
      };
    }

    case "tiered_flat": {
      const basis = thresholdBasisAmount(type, config, lines, eligibleLines);
      const result = tierDiscount("flat", config.tiers ?? [], basis);
      const discount = applyDiscountCap(result.discount, eligibleSubtotal, config);
      return {
        discount,
        label: result.appliedTier
          ? `Tier ₹${Math.round(result.appliedTier)} → ₹${Math.round(discount)} OFF`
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
