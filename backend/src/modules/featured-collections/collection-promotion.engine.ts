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
  unitIndex: number;
  sourceKey?: string;
  lineIndex: number;
  itemId: string;
  variant?: string;
  unitPrice: number;
};

const collectionSubtotal = (lines: CollectionPricingLine[]) =>
  roundMoney(lines.reduce((sum, line) => sum + line.itemTotal, 0));

const productSubtotal = (lines: CollectionPricingLine[]) =>
  roundMoney(
    lines.reduce(
      (sum, line) =>
        sum + Math.max(0, Number(line.unitPrice) || 0) * Math.max(0, Number(line.quantity) || 0),
      0,
    ),
  );

const buildUnits = (lines: CollectionPricingLine[]) => {
  const units: PromotionUnit[] = [];
  let unitIndex = 0;

  lines.forEach((line, lineIndex) => {
    const quantity = Math.max(0, Math.floor(Number(line.quantity) || 0));
    for (let quantityIndex = 0; quantityIndex < quantity; quantityIndex += 1) {
      units.push({
        unitIndex,
        sourceKey: line.sourceKey,
        lineIndex,
        itemId: String(line.itemId),
        variant: line.variant,
        unitPrice: Math.max(0, Number(line.unitPrice) || 0),
      });
      unitIndex += 1;
    }
  });

  return units;
};

const selectorMatchesUnit = (
  unit: Pick<PromotionUnit, "itemId" | "variant">,
  selector: CollectionPromotionItemSelector,
) => {
  if (String(unit.itemId) !== String(selector.itemId)) return false;

  const variants = Array.isArray(selector.variants)
    ? selector.variants
        .filter(Boolean)
        .map((value) => String(value).trim().toLowerCase())
    : [];

  return (
    variants.length === 0 ||
    variants.includes(String(unit.variant ?? "").trim().toLowerCase())
  );
};


type PromotionVariantScope = {
  itemId: string;
  /**
   * `null` means every active variant of the product.
   * A non-empty array means only those normalized variant names.
   */
  variants: string[] | null;
};

const promotionScopeSelectors = (
  config: CollectionPromotionConfig,
) => {
  const selectors: CollectionPromotionItemSelector[] = [];

  for (const group of [
    config.eligibleItems,
    config.buyItems,
    config.getItems,
    config.bundleItems,
  ]) {
    if (Array.isArray(group)) selectors.push(...group);
  }

  if (config.addonTarget) selectors.push(config.addonTarget);

  return selectors.filter((selector) => selector?.itemId);
};

export const getPromotionVariantScope = (
  productIds: Iterable<string>,
  config: CollectionPromotionConfig = {},
): PromotionVariantScope[] => {
  const productSet = new Set([...productIds].map((value) => String(value)));
  if (productSet.size === 0) return [];

  const selectors = promotionScopeSelectors(config);

  // A promotion without explicit target selectors uses the whole collection.
  if (selectors.length === 0) {
    return [...productSet].map((itemId) => ({
      itemId,
      variants: null,
    }));
  }

  const scope = new Map<string, string[] | null>();

  for (const selector of selectors) {
    const itemId = String(selector.itemId);
    if (!productSet.has(itemId)) continue;

    const variants = Array.isArray(selector.variants)
      ? [...new Set(
          selector.variants
            .filter(Boolean)
            .map((value) => String(value).trim().toLowerCase()),
        )]
      : [];

    const current = scope.get(itemId);

    if (current === null) continue;

    // Empty variants means "all variants" for that selector.
    if (variants.length === 0) {
      scope.set(itemId, null);
      continue;
    }

    if (!current) {
      scope.set(itemId, variants);
      continue;
    }

    scope.set(itemId, [...new Set([...current, ...variants])]);
  }

  return [...scope.entries()].map(([itemId, variants]) => ({
    itemId,
    variants,
  }));
};

export const promotionVariantScopesOverlap = (
  left: PromotionVariantScope[],
  right: PromotionVariantScope[],
) => {
  const rightByItem = new Map(
    right.map((entry) => [entry.itemId, entry.variants]),
  );

  for (const leftEntry of left) {
    const rightVariants = rightByItem.get(leftEntry.itemId);
    if (rightVariants === undefined) continue;

    if (leftEntry.variants === null || rightVariants === null) {
      return true;
    }

    const rightSet = new Set(rightVariants);
    if (leftEntry.variants.some((variant) => rightSet.has(variant))) {
      return true;
    }
  }

  return false;
};

const promotionScopeUnitKeys = (
  config: CollectionPromotionConfig,
  lines: CollectionPricingLine[],
) => {
  const selectors = promotionScopeSelectors(config);
  const units = buildUnits(lines);

  const scopedUnits =
    selectors.length === 0
      ? units
      : units.filter((unit) =>
          selectors.some((selector) => selectorMatchesUnit(unit, selector)),
        );

  return new Set(
    scopedUnits.map(
      (unit) => `${String(unit.itemId)}::${String(unit.variant ?? "").trim().toLowerCase()}`,
    ),
  );
};

const unitsMatchingSelectors = (
  units: PromotionUnit[],
  selectors?: CollectionPromotionItemSelector[],
) => {
  if (!Array.isArray(selectors) || selectors.length === 0) return [...units];
  return units.filter((unit) =>
    selectors.some((selector) => selectorMatchesUnit(unit, selector)),
  );
};

const lineMatchesSelector = (
  line: CollectionPricingLine,
  selector: CollectionPromotionItemSelector,
) =>
  selectorMatchesUnit(
    {
      itemId: String(line.itemId),
      variant: line.variant,
    },
    selector,
  );

const linesForSelectors = (
  lines: CollectionPricingLine[],
  selectors?: CollectionPromotionItemSelector[],
) => {
  if (!Array.isArray(selectors) || selectors.length === 0) return [...lines];
  return lines.filter((line) =>
    selectors.some((selector) => lineMatchesSelector(line, selector)),
  );
};

const maxPromotionApplications = (value: unknown) => {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) {
    return Number.POSITIVE_INFINITY;
  }
  return Math.floor(parsed);
};

const capDiscount = (discount: number, config: CollectionPromotionConfig) => {
  const maxDiscount = Number(config.maxDiscountAmount);
  if (!Number.isFinite(maxDiscount) || maxDiscount < 0) {
    return roundMoney(Math.max(0, discount));
  }
  return roundMoney(Math.min(Math.max(0, discount), maxDiscount));
};

const rewardSelectionMode = (
  config: CollectionPromotionConfig,
) => config.rewardSelection?.mode ?? "cheapest";

const rewardSelectionMatches = (
  unit: PromotionUnit,
  config: CollectionPromotionConfig,
) => {
  const selection = config.rewardSelection;
  if (!selection) return true;

  if (
    selection.mode === "specific_product" &&
    selection.itemId &&
    String(unit.itemId) !== String(selection.itemId)
  ) {
    return false;
  }

  if (
    selection.mode === "specific_variant" &&
    selection.itemId &&
    String(unit.itemId) !== String(selection.itemId)
  ) {
    return false;
  }

  if (selection.mode === "specific_variant") {
    const variants = Array.isArray(selection.variants)
      ? selection.variants.filter(Boolean).map((value) => String(value).trim().toLowerCase())
      : [];
    if (variants.length > 0) {
      return variants.includes(String(unit.variant ?? "").trim().toLowerCase());
    }
    if (selection.variant) {
      return String(unit.variant ?? "").trim().toLowerCase() ===
        String(selection.variant).trim().toLowerCase();
    }
  }

  return true;
};

const selectRewardUnit = (
  units: PromotionUnit[],
  config: CollectionPromotionConfig,
) => {
  const candidates = units.filter((unit) => rewardSelectionMatches(unit, config));
  if (candidates.length === 0) return null;

  switch (rewardSelectionMode(config)) {
    case "most_expensive":
      return [...candidates].sort((a, b) => b.unitPrice - a.unitPrice)[0] ?? null;
    case "same_product": {
      const seed = candidates[0];
      const sameProduct = candidates.filter(
        (candidate) => candidate.itemId === seed.itemId,
      );
      return sameProduct.sort((a, b) => a.unitPrice - b.unitPrice)[0] ?? seed;
    }
    case "specific_product":
    case "specific_variant":
      return candidates.sort((a, b) => a.unitPrice - b.unitPrice)[0] ?? null;
    case "cheapest":
    default:
      return [...candidates].sort((a, b) => a.unitPrice - b.unitPrice)[0] ?? null;
  }
};

const groupRewardUnits = (units: PromotionUnit[]) => {
  const grouped = new Map<
    string,
    { sourceKey?: string; lineIndex?: number; itemId: string; variant?: string; quantity: number; unitPrice: number }
  >();

  for (const unit of units) {
    const key = `${unit.sourceKey ?? unit.lineIndex}:${unit.itemId}::${unit.variant ?? ""}`;
    const current = grouped.get(key);
    if (current) {
      current.quantity += 1;
    } else {
      grouped.set(key, {
        sourceKey: unit.sourceKey,
        lineIndex: unit.lineIndex,
        itemId: unit.itemId,
        variant: unit.variant,
        quantity: 1,
        unitPrice: unit.unitPrice,
      });
    }
  }

  return Array.from(grouped.values());
};

const discountForUnits = (units: PromotionUnit[], percent: number) =>
  roundMoney(
    units.reduce(
      (sum, unit) => sum + unit.unitPrice * (percent / 100),
      0,
    ),
  );

const pairDiscount = (
  units: PromotionUnit[],
  pairSize: number,
  percent: number,
  config: CollectionPromotionConfig,
) => {
  if (pairSize < 1) return { discount: 0, rewardUnits: [] as ReturnType<typeof groupRewardUnits> };

  const sorted = [...units].sort((a, b) => a.unitPrice - b.unitPrice);
  const applications = Math.min(
    Math.floor(sorted.length / pairSize),
    maxPromotionApplications(config.maxApplicationsPerOrder),
  );
  const rewardUnits: PromotionUnit[] = [];

  for (let index = 0; index < applications; index += 1) {
    const group = sorted.slice(index * pairSize, (index + 1) * pairSize);
    const reward = selectRewardUnit(group, config);
    if (reward) rewardUnits.push(reward);
  }

  return {
    discount: discountForUnits(rewardUnits, percent),
    rewardUnits: groupRewardUnits(rewardUnits),
  };
};

const bundleDiscount = (
  lines: CollectionPricingLine[],
  config: CollectionPromotionConfig,
  type: "fixed_combo_price" | "mix_match_fixed_price" | "any_x_fixed_price",
) => {
  const bundleQuantity = Math.max(
    1,
    Math.floor(positiveNumber(config.bundleQuantity, 2)),
  );
  const fixedPrice = Math.max(0, Number(config.fixedPrice ?? 0));
  const maxApplications = maxPromotionApplications(config.maxApplicationsPerOrder);
  let discount = 0;

  const allUnits = buildUnits(lines);
  if (allUnits.length < bundleQuantity) return 0;

  if (
    type === "fixed_combo_price" &&
    Array.isArray(config.bundleItems) &&
    config.bundleItems.length > 0
  ) {
    const slots = config.bundleItems.filter((selector) => selector?.itemId);
    if (slots.length !== bundleQuantity) return 0;

    const remaining = [...allUnits];
    let applications = 0;

    while (applications < maxApplications) {
      const selected: PromotionUnit[] = [];
      const consumedIndexes = new Set<number>();

      for (const slot of slots) {
        const index = remaining.findIndex(
          (unit, unitIndex) =>
            !consumedIndexes.has(unitIndex) && selectorMatchesUnit(unit, slot),
        );
        if (index < 0) {
          selected.length = 0;
          break;
        }
        consumedIndexes.add(index);
        selected.push(remaining[index]);
      }

      if (selected.length !== slots.length) break;

      for (const index of [...consumedIndexes].sort((a, b) => b - a)) {
        remaining.splice(index, 1);
      }

      const original = selected.reduce((sum, unit) => sum + unit.unitPrice, 0);
      discount += Math.max(0, original - fixedPrice);
      applications += 1;
    }

    return roundMoney(discount);
  }

  const selectors =
    type === "any_x_fixed_price" || type === "mix_match_fixed_price"
      ? config.bundleItems
      : undefined;
  let remaining = unitsMatchingSelectors(allUnits, selectors);
  let applications = 0;

  while (
    remaining.length >= bundleQuantity &&
    applications < maxApplications
  ) {
    const group = [...remaining]
      .sort((a, b) => b.unitPrice - a.unitPrice)
      .slice(0, bundleQuantity);
    const selectedUnitIndexes = new Set(group.map((unit) => unit.unitIndex));
    remaining = remaining.filter((unit) => !selectedUnitIndexes.has(unit.unitIndex));
    const original = group.reduce((sum, unit) => sum + unit.unitPrice, 0);
    discount += Math.max(0, original - fixedPrice);
    applications += 1;
  }

  return roundMoney(discount);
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
    discountType,
    discountValue: value,
    freeItemId: selected.freeItemId,
    freeQuantity: selected.freeQuantity,
    rewardVariant: selected.rewardVariant,
  };
};

const addonDiscount = (
  lines: CollectionPricingLine[],
  config: CollectionPromotionConfig,
  percentage: number,
) => {
  const allowedAddonIds = new Set(
    (Array.isArray(config.addonIds) ? config.addonIds : []).map(String),
  );
  const target = config.addonTarget;
  let remainingQuantity = Math.max(
    0,
    Math.floor(positiveNumber(config.addonMaxQuantity, Number.POSITIVE_INFINITY)),
  );
  if (!Number.isFinite(remainingQuantity) || remainingQuantity <= 0) {
    remainingQuantity = Number.MAX_SAFE_INTEGER;
  }

  let discount = 0;
  for (const line of lines) {
    if (target && !lineMatchesSelector(line, target)) continue;

    for (const addon of line.addons ?? []) {
      if (!allowedAddonIds.has(String(addon.addonId))) continue;
      if (remainingQuantity <= 0) break;

      const lineQuantity = Math.max(1, Math.floor(Number(line.quantity) || 1));
      const addonUnitQuantity = Math.max(0, Math.floor(Number(addon.quantity) || 0));
      const quantity = Math.min(
        remainingQuantity,
        addonUnitQuantity * lineQuantity,
      );
      discount += Number(addon.price) * quantity * (percentage / 100);
      remainingQuantity -= quantity;
    }
  }

  return roundMoney(discount);
};

const rewardSelectorsForConfiguredItem = (
  config: CollectionPromotionConfig,
) => {
  if (!config.rewardItemId) return [];
  return [
    {
      itemId: String(config.rewardItemId),
      variants: config.rewardVariant ? [String(config.rewardVariant)] : [],
    },
  ];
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

  const eligibleLines = linesForSelectors(lines, config.eligibleItems);
  const eligibleUnits = buildUnits(eligibleLines);
  const basisLines =
    config.thresholdBasis === "eligible" ? eligibleLines : lines;
  const basis = collectionSubtotal(basisLines);

  let result: CollectionPromotionCalculation;

  switch (type) {
    case "percentage": {
      const percent = clampPercent(config.discountValue);
      result = {
        discount: roundMoney(
          productSubtotal(eligibleLines) * (percent / 100),
        ),
        label: `${percent}% OFF`,
      };
      break;
    }

    case "flat": {
      const amount = positiveNumber(config.discountValue);
      result = {
        discount: Math.min(productSubtotal(eligibleLines), amount),
        label: `₹${Math.round(amount)} OFF`,
      };
      break;
    }

    case "quantity_percentage": {
      const minimum = Math.max(1, Math.floor(positiveNumber(config.minQuantity, 2)));
      const quantity = eligibleUnits.length;
      if (quantity < minimum) {
        result = { discount: 0, label: `Buy ${minimum}+ for offer` };
        break;
      }
      const percent = clampPercent(config.discountValue);
      result = {
        discount: roundMoney(productSubtotal(eligibleLines) * (percent / 100)),
        label: `${percent}% OFF at ${minimum}+ items`,
      };
      break;
    }

    case "quantity_flat": {
      const minimum = Math.max(1, Math.floor(positiveNumber(config.minQuantity, 2)));
      const quantity = eligibleUnits.length;
      if (quantity < minimum) {
        result = { discount: 0, label: `Buy ${minimum}+ for offer` };
        break;
      }
      const amount = positiveNumber(config.discountValue);
      result = {
        discount: Math.min(productSubtotal(eligibleLines), amount),
        label: `₹${Math.round(amount)} OFF at ${minimum}+ items`,
      };
      break;
    }

    case "bogo": {
      const pair = pairDiscount(eligibleUnits, 2, 100, config);
      result = {
        discount: pair.discount,
        label: "Buy 1 Get 1 Free · cheapest eligible item free",
        rewardUnits: pair.rewardUnits,
        rewardUnitsIncludedInDiscount: true,
      };
      break;
    }

    case "second_item_percentage": {
      const percent = clampPercent(config.discountValue);
      const pair = pairDiscount(eligibleUnits, 2, percent, config);
      result = {
        discount: pair.discount,
        label: `2nd item ${percent}% OFF`,
      };
      break;
    }

    case "nth_item_free": {
      const nth = Math.max(2, Math.floor(positiveNumber(config.nth, 2)));
      const applications = Math.min(
        Math.floor(eligibleUnits.length / nth),
        maxPromotionApplications(config.maxApplicationsPerOrder),
      );
      const selectedRewards: PromotionUnit[] = [];
      for (let index = 0; index < applications; index += 1) {
        const group = eligibleUnits.slice(index * nth, (index + 1) * nth);
        const reward = selectRewardUnit(group, config);
        if (reward) selectedRewards.push(reward);
      }
      result = {
        discount: discountForUnits(selectedRewards, 100),
        label: `Every ${ordinal(nth)} item FREE`,
        rewardUnits: groupRewardUnits(selectedRewards),
        rewardUnitsIncludedInDiscount: true,
      };
      break;
    }

    case "nth_item_percentage": {
      const nth = Math.max(2, Math.floor(positiveNumber(config.nth, 2)));
      const applications = Math.min(
        Math.floor(eligibleUnits.length / nth),
        maxPromotionApplications(config.maxApplicationsPerOrder),
      );
      const percent = clampPercent(config.discountValue);
      const selectedRewards: PromotionUnit[] = [];
      for (let index = 0; index < applications; index += 1) {
        const group = eligibleUnits.slice(index * nth, (index + 1) * nth);
        const reward = selectRewardUnit(group, config);
        if (reward) selectedRewards.push(reward);
      }
      result = {
        discount: discountForUnits(selectedRewards, percent),
        label: `Every ${ordinal(nth)} item ${percent}% OFF`,
      };
      break;
    }

    case "buy_x_get_y_free":
    case "buy_x_get_y_discount": {
      const buyQuantity = Math.max(1, Math.floor(positiveNumber(config.buyQuantity, 1)));
      const getQuantity = Math.max(1, Math.floor(positiveNumber(config.getQuantity, 1)));
      const buySelectors = Array.isArray(config.buyItems)
        ? config.buyItems.filter((selector) => selector?.itemId)
        : [];
      const getSelectors = Array.isArray(config.getItems)
        ? config.getItems.filter((selector) => selector?.itemId)
        : [];
      const allUnits = buildUnits(lines);
      const buyUnits = unitsMatchingSelectors(allUnits, buySelectors);
      const applications = getSelectors.length > 0
        ? Math.min(
            Math.floor(buyUnits.length / buyQuantity),
            maxPromotionApplications(config.maxApplicationsPerOrder),
          )
        : Math.min(
            Math.floor(buyUnits.length / buyQuantity),
            Math.floor(allUnits.length / (buyQuantity + getQuantity)),
            maxPromotionApplications(config.maxApplicationsPerOrder),
          );
      const rewardQuantity = applications * getQuantity;
      const percent =
        type === "buy_x_get_y_discount"
          ? clampPercent(config.getDiscountPercentage)
          : 100;

      if (getSelectors.length > 0) {
        result = {
          discount: 0,
          label:
            type === "buy_x_get_y_discount"
              ? `Buy ${buyQuantity} Get ${getQuantity} at ${percent}% OFF`
              : `Buy ${buyQuantity} Get ${getQuantity} Free`,
          configuredRewardSelectors: getSelectors,
          configuredRewardQuantity: rewardQuantity,
          rewardDiscountPercentage: percent,
        };
        break;
      }

      // Legacy fallback when no explicit get selector exists: each application
      // consumes buy units plus reward units from the same collection scope.
      // The qualifying buy units are consumed first, then the cheapest remaining
      // units become the rewards.
      const allUnitsForFallback = allUnits;
      const consumedBuyUnitIndexes = new Set(
        buyUnits.slice(0, applications * buyQuantity).map((unit) => unit.unitIndex),
      );
      const remaining = allUnitsForFallback.filter(
        (unit) => !consumedBuyUnitIndexes.has(unit.unitIndex),
      );
      const rewardCount = Math.min(rewardQuantity, remaining.length);
      const rewardUnits = [...remaining]
        .sort((a, b) => a.unitPrice - b.unitPrice)
        .slice(0, rewardCount);
      result = {
        discount: discountForUnits(rewardUnits, percent),
        label:
          type === "buy_x_get_y_discount"
            ? `Buy ${buyQuantity} Get ${getQuantity} at ${percent}% OFF`
            : `Buy ${buyQuantity} Get ${getQuantity} Free`,
        rewardUnits: groupRewardUnits(rewardUnits),
        rewardUnitsIncludedInDiscount: type === "buy_x_get_y_free",
      };
      break;
    }

    case "fixed_combo_price":
    case "mix_match_fixed_price":
    case "any_x_fixed_price": {
      const bundleQuantity = Math.max(
        1,
        Math.floor(positiveNumber(config.bundleQuantity, 2)),
      );
      result = {
        discount: bundleDiscount(lines, config, type),
        label: `${bundleQuantity} for ₹${Math.round(Number(config.fixedPrice ?? 0))}`,
      };
      break;
    }

    case "free_addon": {
      result = {
        discount: addonDiscount(eligibleLines, config, 100),
        label: "Free add-on",
      };
      break;
    }

    case "discounted_addon": {
      const percent = clampPercent(
        config.addonDiscountPercentage ?? config.discountValue,
      );
      result = {
        discount: addonDiscount(eligibleLines, config, percent),
        label: `Add-on ${percent}% OFF`,
      };
      break;
    }

    case "spend_threshold_flat": {
      const threshold = positiveNumber(config.thresholdAmount);
      if (basis < threshold) {
        result = { discount: 0, label: `Spend ₹${Math.round(threshold)} to unlock` };
        break;
      }
      const amount = positiveNumber(config.discountValue);
      result = {
        discount: Math.min(basis, amount),
        label: `Spend ₹${Math.round(threshold)} → ₹${Math.round(amount)} OFF`,
      };
      break;
    }

    case "spend_threshold_percentage": {
      const threshold = positiveNumber(config.thresholdAmount);
      if (basis < threshold) {
        result = { discount: 0, label: `Spend ₹${Math.round(threshold)} to unlock` };
        break;
      }
      const percent = clampPercent(config.discountValue);
      result = {
        discount: roundMoney(basis * (percent / 100)),
        label: `Spend ₹${Math.round(threshold)} → ${percent}% OFF`,
      };
      break;
    }

    case "spend_threshold_free_item": {
      const threshold = positiveNumber(config.thresholdAmount);
      const rewardSelectors = rewardSelectorsForConfiguredItem(config);
      if (basis < threshold || rewardSelectors.length === 0) {
        result = { discount: 0, label: `Spend ₹${Math.round(threshold)} to unlock free item` };
        break;
      }
      result = {
        discount: 0,
        label: `Spend ₹${Math.round(threshold)} → Free item`,
        configuredRewardSelectors: rewardSelectors,
        configuredRewardQuantity: Math.max(
          1,
          Math.floor(positiveNumber(config.rewardQuantity, 1)),
        ),
        rewardDiscountPercentage: 100,
        freeItemId: config.rewardItemId,
        freeQuantity: Math.max(1, Math.floor(positiveNumber(config.rewardQuantity, 1))),
        rewardVariant: config.rewardVariant,
      };
      break;
    }

    case "tiered_percentage":
    case "tiered_flat": {
      const tierResult = tierDiscount(
        type === "tiered_percentage" ? "percentage" : "flat",
        config.tiers ?? [],
        basis,
      );
      result = {
        discount: tierResult.discount,
        label: tierResult.appliedTier
          ? `Tier ₹${Math.round(tierResult.appliedTier)} → ${
              tierResult.discountType === "percentage"
                ? `${Math.round(Number(tierResult.discountValue ?? 0))}% OFF`
                : `₹${Math.round(Number(tierResult.discountValue ?? 0))} OFF`
            }`
          : "Add items to unlock the next tier",
        appliedTier: tierResult.appliedTier,
        freeItemId: tierResult.freeItemId,
        freeQuantity: tierResult.freeQuantity,
        rewardVariant: tierResult.rewardVariant,
        ...(tierResult.freeItemId
          ? {
              configuredRewardSelectors: [
                {
                  itemId: String(tierResult.freeItemId),
                  variants: tierResult.rewardVariant
                    ? [tierResult.rewardVariant]
                    : [],
                },
              ],
              configuredRewardQuantity: Math.max(
                1,
                Math.floor(Number(tierResult.freeQuantity ?? 1)),
              ),
              rewardDiscountPercentage: 100,
            }
          : {}),
      };
      break;
    }

    default:
      result = { discount: 0, label: "" };
      break;
  }

  result.discount = capDiscount(Math.min(subtotal, result.discount), config);
  return result;
};

export const isCollectionPromotionApplied = (calculation: CollectionPromotionCalculation) =>
  calculation.discount > 0 ||
  (Array.isArray(calculation.rewardUnits) && calculation.rewardUnits.length > 0) ||
  Number(calculation.configuredRewardQuantity ?? 0) > 0 ||
  (Boolean(calculation.freeItemId) && Number(calculation.freeQuantity ?? 0) > 0);

export const getEffectiveCollectionContexts = (
  contexts: import("./featured-collection.types.js").CollectionContext[],
  getLinesForContext?: (context: import("./featured-collection.types.js").CollectionContext) => CollectionPricingLine[],
) => {
  if (contexts.length <= 1) return [...contexts];

  const sorted = [...contexts].sort((a, b) => {
    const priorityA = Number.isFinite(Number(a.promotion.config.priority))
      ? Number(a.promotion.config.priority)
      : 100;
    const priorityB = Number.isFinite(Number(b.promotion.config.priority))
      ? Number(b.promotion.config.priority)
      : 100;
    if (priorityA !== priorityB) return priorityA - priorityB;
    return a.collectionId.localeCompare(b.collectionId);
  });

  const scopeByCollection = new Map<string, Set<string>>();
  if (getLinesForContext) {
    for (const context of sorted) {
      scopeByCollection.set(
        context.collectionId,
        promotionScopeUnitKeys(
          context.promotion.config,
          getLinesForContext(context),
        ),
      );
    }
  }

  const overlaps = (left: typeof sorted[number], right: typeof sorted[number]) => {
    if (!getLinesForContext) return true;

    const leftScope = scopeByCollection.get(left.collectionId) ?? new Set<string>();
    const rightScope = scopeByCollection.get(right.collectionId) ?? new Set<string>();

    for (const key of leftScope) {
      if (rightScope.has(key)) return true;
    }
    return false;
  };

  // Lower priority number wins when two promotions compete for the same
  // product variant. Different variants can coexist even when the offers are
  // both marked non-stackable.
  const effective: typeof sorted = [];

  for (const context of sorted) {
    const contextBlocksStacking =
      context.promotion.config.stacking?.allowFeaturedCollectionStacking === false;

    const suppressed = effective.some((existing) => {
      if (!overlaps(existing, context)) return false;

      const existingBlocksStacking =
        existing.promotion.config.stacking?.allowFeaturedCollectionStacking === false;

      return existingBlocksStacking || contextBlocksStacking;
    });

    if (!suppressed) effective.push(context);
  }

  return effective;
};

export { roundMoney, selectorMatchesUnit };
