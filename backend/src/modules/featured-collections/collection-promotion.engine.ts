import type {
  CollectionPricingLine,
  CollectionPromotionCalculation,
  CollectionPromotionConfig,
  CollectionPromotionItemSelector,
  CollectionContext,
  CollectionPromotionRewardSelection,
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

type Unit = {
  unitIndex: number;
  lineIndex: number;
  itemId: string;
  variant?: string;
  unitPrice: number;
  lineTotal: number;
};

const buildUnits = (lines: CollectionPricingLine[]): Unit[] => {
  const units: Unit[] = [];
  lines.forEach((line, lineIndex) => {
    const quantity = Math.max(0, Math.floor(line.quantity));
    const perUnitLineTotal = quantity > 0 ? Number(line.itemTotal) / quantity : 0;
    for (let quantityIndex = 0; quantityIndex < quantity; quantityIndex += 1) {
      units.push({
        unitIndex: units.length,
        lineIndex,
        itemId: String(line.itemId),
        variant: line.variant,
        unitPrice: Math.max(0, Number(line.unitPrice) || 0),
        lineTotal: Math.max(0, perUnitLineTotal),
      });
    }
  });
  return units;
};

const selectorMatchesUnit = (
  unit: Unit,
  selectors?: CollectionPromotionItemSelector[],
) => {
  if (!selectors || selectors.length === 0) return true;
  return selectors.some((selector) => {
    if (String(selector.itemId) !== unit.itemId) return false;
    const variants = Array.isArray(selector.variants) ? selector.variants : [];
    if (variants.length === 0) return true;
    return variants.some(
      (variant) => String(variant).toLowerCase() === String(unit.variant ?? "").toLowerCase(),
    );
  });
};

const eligibleUnitsFor = (
  lines: CollectionPricingLine[],
  selectors?: CollectionPromotionItemSelector[],
) => {
  const units = buildUnits(lines);
  return units.filter((unit) => selectorMatchesUnit(unit, selectors));
};

const rewardUnitsForUnits = (units: Unit[]) => {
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

const selectUnits = (
  units: Unit[],
  count: number,
  mode: "cheapest" | "most_expensive" = "cheapest",
) => {
  const sorted = [...units].sort((a, b) =>
    mode === "most_expensive"
      ? b.unitPrice - a.unitPrice || a.unitIndex - b.unitIndex
      : a.unitPrice - b.unitPrice || a.unitIndex - b.unitIndex,
  );
  return sorted.slice(0, Math.max(0, count));
};

const discountForUnits = (
  units: Unit[],
  percentage = 100,
  includeAddonValue = false,
) =>
  roundMoney(
    units.reduce(
      (sum, unit) =>
        sum +
        (includeAddonValue ? unit.lineTotal : unit.unitPrice) *
          (percentage / 100),
      0,
    ),
  );

const capDiscount = (
  discount: number,
  subtotal: number,
  config: CollectionPromotionConfig,
) => {
  const configuredCap = Number(config.maxDiscountAmount);
  const capped =
    Number.isFinite(configuredCap) && configuredCap >= 0
      ? Math.min(discount, configuredCap)
      : discount;
  return roundMoney(Math.min(subtotal, Math.max(0, capped)));
};

const positiveInteger = (value: unknown, fallback = 1) => {
  const parsed = Math.floor(Number(value));
  return Number.isFinite(parsed) && parsed >= 1 ? parsed : fallback;
};

const maxApplications = (config: CollectionPromotionConfig) => {
  if (config.maxApplicationsPerOrder == null) return Number.POSITIVE_INFINITY;
  return positiveInteger(config.maxApplicationsPerOrder, 1);
};

const selectedBasisLines = (
  lines: CollectionPricingLine[],
  config: CollectionPromotionConfig,
) => {
  if (config.thresholdBasis !== "eligible" || !config.eligibleItems?.length) {
    return lines;
  }
  const selectors = config.eligibleItems;
  const filtered = lines.filter((line) =>
    selectorMatchesUnit(
      {
        unitIndex: -1,
        lineIndex: -1,
        itemId: String(line.itemId),
        variant: line.variant,
        unitPrice: Number(line.unitPrice) || 0,
        lineTotal: Number(line.itemTotal) || 0,
      },
      selectors,
    ),
  );
  return filtered;
};

const chooseRewardSelection = (
  units: Unit[],
  count: number,
  selection?: CollectionPromotionRewardSelection,
  lines: CollectionPricingLine[] = [],
  nth = 2,
) => {
  if (count <= 0) return [];
  const mode = selection?.mode ?? "cheapest";

  if (mode === "specific_product") {
    return selectUnits(
      units.filter((unit) => String(unit.itemId) === String(selection?.itemId ?? "")),
      count,
      "cheapest",
    );
  }

  if (mode === "specific_variant") {
    return selectUnits(
      units.filter(
        (unit) =>
          String(unit.itemId) === String(selection?.itemId ?? "") &&
          (selection?.variants ?? []).some(
            (variant) => String(variant).toLowerCase() === String(unit.variant ?? "").toLowerCase(),
          ),
      ),
      count,
      "cheapest",
    );
  }

  if (mode === "same_product") {
    const sameProductCandidates = lines
      .filter((line) => Math.max(0, Math.floor(line.quantity)) >= nth)
      .map((line) => String(line.itemId));
    return selectUnits(
      units.filter((unit) => sameProductCandidates.includes(unit.itemId)),
      count,
      "most_expensive",
    );
  }

  return selectUnits(
    units,
    count,
    mode === "most_expensive" ? "most_expensive" : "cheapest",
  );
};


const maxWeightExactBundleDiscount = (
  units: Unit[],
  selectors: CollectionPromotionItemSelector[],
  bundleQuantity: number,
  fixedPrice: number,
  applicationCap: number,
) => {
  if (selectors.length !== bundleQuantity || bundleQuantity < 1) return 0;

  const maxApplications = Math.min(
    applicationCap,
    Math.floor(units.length / bundleQuantity),
  );
  if (maxApplications <= 0) return 0;

  const BIG_COST = 1_000_000_000;
  let bestDiscount = 0;

  for (let applicationCount = 1; applicationCount <= maxApplications; applicationCount += 1) {
    const slotCount = selectors.length * applicationCount;
    const rowCount = slotCount;
    const columnCount = units.length;

    // Hungarian assignment: every slot must be assigned to a distinct cart unit.
    // A forbidden selector match receives a very large penalty and is rejected
    // after the assignment, so legacy/targeted combo rules never consume an
    // ineligible variant.
    const u = Array<number>(rowCount + 1).fill(0);
    const v = Array<number>(columnCount + 1).fill(0);
    const p = Array<number>(columnCount + 1).fill(0);
    const way = Array<number>(columnCount + 1).fill(0);

    let assignmentFeasible = true;

    for (let row = 1; row <= rowCount; row += 1) {
      p[0] = row;
      let column0 = 0;
      const minValue = Array<number>(columnCount + 1).fill(Number.POSITIVE_INFINITY);
      const used = Array<boolean>(columnCount + 1).fill(false);

      do {
        used[column0] = true;
        const rowIndex = p[column0]! - 1;
        const selector = selectors[rowIndex % selectors.length]!;
        let delta = Number.POSITIVE_INFINITY;
        let nextColumn = 0;

        for (let column = 1; column <= columnCount; column += 1) {
          if (used[column]) continue;

          const unit = units[column - 1]!;
          const cost = selectorMatchesUnit(unit, [selector])
            ? -Math.max(0, unit.unitPrice)
            : BIG_COST;
          const current = cost - u[p[column0]!]! - v[column]!;

          if (current < minValue[column]!) {
            minValue[column] = current;
            way[column] = column0;
          }
          if (minValue[column]! < delta) {
            delta = minValue[column]!;
            nextColumn = column;
          }
        }

        for (let column = 0; column <= columnCount; column += 1) {
          if (used[column]) {
            u[p[column]!]! += delta;
            v[column]! -= delta;
          } else {
            minValue[column]! -= delta;
          }
        }

        column0 = nextColumn;
      } while (p[column0] !== 0);

      do {
        const previousColumn = way[column0]!;
        p[column0] = p[previousColumn]!;
        column0 = previousColumn;
      } while (column0 !== 0);
    }

    let totalOriginalValue = 0;
    for (let column = 1; column <= columnCount; column += 1) {
      const row = p[column];
      if (!row) continue;
      const rowIndex = row - 1;
      const selector = selectors[rowIndex % selectors.length]!;
      const unit = units[column - 1]!;
      if (!selectorMatchesUnit(unit, [selector])) {
        assignmentFeasible = false;
        break;
      }
      totalOriginalValue += Math.max(0, unit.unitPrice);
    }

    if (!assignmentFeasible) continue;

    const discount = roundMoney(
      Math.max(0, totalOriginalValue - fixedPrice * applicationCount),
    );
    bestDiscount = Math.max(bestDiscount, discount);
  }

  return bestDiscount;
};

const matchComboBundles = (
  units: Unit[],
  type: "fixed_combo_price" | "mix_match_fixed_price" | "any_x_fixed_price",
  bundleQuantity: number,
  fixedPrice: number,
  selectors: CollectionPromotionItemSelector[] | undefined,
  applicationCap: number,
) => {
  if (type === "fixed_combo_price" && selectors?.length) {
    const discount = maxWeightExactBundleDiscount(
      units,
      selectors,
      bundleQuantity,
      fixedPrice,
      applicationCap,
    );
    return { bundles: [], discount };
  }

  const bundles: Unit[][] = [];
  let remaining = [...units];

  while (bundles.length < applicationCap && remaining.length >= bundleQuantity) {
    const candidateUnits = selectors?.length
      ? remaining.filter((unit) => selectorMatchesUnit(unit, selectors))
      : remaining;
    if (candidateUnits.length < bundleQuantity) break;

    const bundle = selectUnits(candidateUnits, bundleQuantity, "most_expensive");
    bundles.push(bundle);
    const used = new Set(bundle.map((unit) => unit.unitIndex));
    remaining = remaining.filter((unit) => !used.has(unit.unitIndex));
  }

  const discount = roundMoney(
    bundles.reduce((sum, bundle) => {
      const original = bundle.reduce((bundleSum, unit) => bundleSum + unit.unitPrice, 0);
      return sum + Math.max(0, original - fixedPrice);
    }, 0),
  );

  return { bundles, discount };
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


export const getEffectiveCollectionContexts = (contexts: CollectionContext[]) => {
  const ordered = [...contexts].sort((a, b) => {
    const priorityA = Number(a.promotion.config.priority ?? 100);
    const priorityB = Number(b.promotion.config.priority ?? 100);
    return priorityA - priorityB || a.collectionId.localeCompare(b.collectionId);
  });

  const selected: CollectionContext[] = [];
  for (const context of ordered) {
    if (selected.length > 0) {
      const currentAllowsStacking = context.promotion.config.stacking?.allowFeaturedCollectionStacking !== false;
      const previousAllowStacking = selected.every(
        (entry) => entry.promotion.config.stacking?.allowFeaturedCollectionStacking !== false,
      );
      if (!currentAllowsStacking || !previousAllowStacking) break;
    }

    selected.push(context);
    if (context.promotion.config.stacking?.allowFeaturedCollectionStacking === false) break;
  }

  return selected;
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

  const eligibleUnits = eligibleUnitsFor(lines, config.eligibleItems);
  const eligibleLineIndexes = new Set(eligibleUnits.map((unit) => unit.lineIndex));
  const eligibleLines = lines.filter((_line, index) => eligibleLineIndexes.has(index));
  const applicableSubtotal = config.eligibleItems?.length
    ? collectionSubtotal(eligibleLines)
    : subtotal;
  const applicationCap = maxApplications(config);
  let calculation: CollectionPromotionCalculation;

  switch (type) {
    case "percentage": {
      calculation = {
        discount: discountForUnits(
          eligibleUnits,
          clampPercent(config.discountValue),
          true,
        ),
        label: `${clampPercent(config.discountValue)}% OFF`,
      };
      break;
    }

    case "flat": {
      const discount = Math.min(applicableSubtotal, positiveNumber(config.discountValue));
      calculation = {
        discount,
        label: `₹${Math.round(discount)} OFF`,
      };
      break;
    }

    case "quantity_percentage": {
      const minimum = Math.max(1, positiveInteger(config.minQuantity, 2));
      const quantity = eligibleUnits.length;
      calculation = quantity < minimum
        ? { discount: 0, label: `Buy ${minimum}+ for offer` }
        : {
            discount: discountForUnits(eligibleUnits, clampPercent(config.discountValue), true),
            label: `${clampPercent(config.discountValue)}% OFF at ${minimum}+ items`,
          };
      break;
    }

    case "quantity_flat": {
      const minimum = Math.max(1, positiveInteger(config.minQuantity, 2));
      if (eligibleUnits.length < minimum) {
        calculation = { discount: 0, label: `Buy ${minimum}+ for offer` };
      } else {
        const discount = Math.min(applicableSubtotal, positiveNumber(config.discountValue));
        calculation = {
          discount,
          label: `₹${Math.round(discount)} OFF at ${minimum}+ items`,
        };
      }
      break;
    }

    case "bogo": {
      const freeUnits = Math.min(
        Math.floor(eligibleUnits.length / 2),
        applicationCap,
      );
      const rewards = selectUnits(eligibleUnits, freeUnits, "cheapest");
      calculation = {
        discount: discountForUnits(rewards),
        label: "Buy 1 Get 1 Free",
        rewardUnits: rewardUnitsForUnits(rewards),
        rewardUnitsIncludedInDiscount: true,
      };
      break;
    }

    case "buy_x_get_y_free":
    case "buy_x_get_y_discount": {
      const buyQuantity = positiveInteger(config.buyQuantity, 1);
      const getQuantity = positiveInteger(config.getQuantity, 1);
      const buySelectors = config.buyItems?.length ? config.buyItems : config.eligibleItems;
      const getSelectors = config.getItems?.length ? config.getItems : config.eligibleItems;

      if (!buySelectors?.length && !getSelectors?.length) {
        const cycle = buyQuantity + getQuantity;
        const applications = Math.min(
          Math.floor(eligibleUnits.length / cycle),
          applicationCap,
        );
        const rewardCount = applications * getQuantity;
        const rewards = selectUnits(eligibleUnits, rewardCount, "cheapest");
        const percent = type === "buy_x_get_y_discount"
          ? clampPercent(config.getDiscountPercentage)
          : 100;
        calculation = {
          discount: discountForUnits(rewards, percent),
          label: type === "buy_x_get_y_free"
            ? `Buy ${buyQuantity} Get ${getQuantity} Free`
            : `Buy ${buyQuantity} Get ${getQuantity} at ${percent}% OFF`,
          rewardUnits: type === "buy_x_get_y_free" ? rewardUnitsForUnits(rewards) : undefined,
          ...(type === "buy_x_get_y_free" ? { rewardUnitsIncludedInDiscount: true } : {}),
        };
        break;
      }

      const allUnits = buildUnits(lines);
      const buyCandidates = allUnits.filter((unit) => selectorMatchesUnit(unit, buySelectors));
      const getCandidates = allUnits.filter((unit) => selectorMatchesUnit(unit, getSelectors));
      const buyCandidateIds = new Set(buyCandidates.map((unit) => unit.unitIndex));
      const intersectionCount = getCandidates.filter((unit) => buyCandidateIds.has(unit.unitIndex)).length;

      let selectedRewards: Unit[] = [];

      for (let applicationCount = 1; applicationCount <= applicationCap; applicationCount += 1) {
        const requiredBuy = buyQuantity * applicationCount;
        const requiredGet = getQuantity * applicationCount;
        if (buyCandidates.length < requiredBuy || getCandidates.length < requiredGet) break;

        const unionCount = buyCandidates.length + getCandidates.length - intersectionCount;
        if (unionCount < requiredBuy + requiredGet) break;

        const overlapCapacity = Math.max(0, buyCandidates.length - requiredBuy);
        const getOnly = getCandidates.filter((unit) => !buyCandidateIds.has(unit.unitIndex));
        const overlap = getCandidates.filter((unit) => buyCandidateIds.has(unit.unitIndex));
        const rankedGetOnly = selectUnits(getOnly, getOnly.length, "most_expensive");
        const rankedOverlap = selectUnits(overlap, overlap.length, "most_expensive");

        let selectedGet: Unit[] | null = null;
        let selectedGetValue = -1;
        const maxOverlapTake = Math.min(requiredGet, overlapCapacity, rankedOverlap.length);
        for (let overlapTake = 0; overlapTake <= maxOverlapTake; overlapTake += 1) {
          const getOnlyTake = requiredGet - overlapTake;
          if (getOnlyTake > rankedGetOnly.length) continue;

          const candidate = [
            ...rankedOverlap.slice(0, overlapTake),
            ...rankedGetOnly.slice(0, getOnlyTake),
          ];
          const candidateValue = candidate.reduce(
            (sum, unit) => sum + Math.max(0, unit.unitPrice),
            0,
          );
          if (candidateValue > selectedGetValue) {
            selectedGetValue = candidateValue;
            selectedGet = candidate;
          }
        }

        if (!selectedGet) break;

        const selectedGetIds = new Set(selectedGet.map((unit) => unit.unitIndex));
        const selectedBuy = selectUnits(
          buyCandidates.filter((unit) => !selectedGetIds.has(unit.unitIndex)),
          requiredBuy,
          "most_expensive",
        );
        if (selectedBuy.length < requiredBuy) break;

        selectedRewards = selectedGet;
      }

      const rewards = selectedRewards;

      const percent = type === "buy_x_get_y_discount"
        ? clampPercent(config.getDiscountPercentage)
        : 100;
      calculation = {
        discount: discountForUnits(rewards, percent),
        label: type === "buy_x_get_y_free"
          ? `Buy ${buyQuantity} Get ${getQuantity} Free`
          : `Buy ${buyQuantity} Get ${getQuantity} at ${percent}% OFF`,
        rewardUnits: type === "buy_x_get_y_free" ? rewardUnitsForUnits(rewards) : undefined,
        ...(type === "buy_x_get_y_free" ? { rewardUnitsIncludedInDiscount: true } : {}),
      };
      break;
    }

    case "second_item_percentage": {
      const applications = Math.min(
        Math.floor(eligibleUnits.length / 2),
        applicationCap,
      );
      const selected = selectUnits(eligibleUnits, applications, "cheapest");
      const percent = clampPercent(config.discountValue);
      calculation = {
        discount: discountForUnits(selected, percent),
        label: `2nd item ${percent}% OFF`,
      };
      break;
    }

    case "nth_item_free":
    case "nth_item_percentage": {
      const nth = Math.max(2, positiveInteger(config.nth, 2));
      const applications = Math.min(Math.floor(eligibleUnits.length / nth), applicationCap);
      const rewarded = chooseRewardSelection(
        eligibleUnits,
        applications,
        config.rewardSelection,
        lines,
        nth,
      );
      const percent = type === "nth_item_free" ? 100 : clampPercent(config.discountValue);
      calculation = {
        discount: discountForUnits(rewarded, percent),
        label: type === "nth_item_free"
          ? `Every ${ordinal(nth)} item FREE`
          : `Every ${ordinal(nth)} item ${percent}% OFF`,
        rewardUnits: type === "nth_item_free" ? rewardUnitsForUnits(rewarded) : undefined,
        ...(type === "nth_item_free" ? { rewardUnitsIncludedInDiscount: true } : {}),
      };
      break;
    }

    case "fixed_combo_price":
    case "mix_match_fixed_price":
    case "any_x_fixed_price": {
      const bundleQuantity = positiveInteger(config.bundleQuantity, 2);
      const fixedPrice = Math.max(0, Number(config.fixedPrice || 0));
      const selectors = config.bundleItems?.length
        ? config.bundleItems
        : config.eligibleItems;
      const result = matchComboBundles(
        eligibleUnits,
        type,
        bundleQuantity,
        fixedPrice,
        selectors,
        applicationCap,
      );
      calculation = {
        discount: result.discount,
        label: `${bundleQuantity} for ₹${Math.round(fixedPrice)}`,
        rewardUnits: undefined,
      };
      break;
    }

    case "free_addon":
    case "discounted_addon": {
      const addonIds = new Set((config.addonIds ?? []).map(String));
      const target = config.addonTarget;
      const maxQuantity = config.addonMaxQuantity != null
        ? positiveInteger(config.addonMaxQuantity, 1)
        : Number.POSITIVE_INFINITY;
      const percent = type === "free_addon"
        ? 100
        : clampPercent(config.addonDiscountPercentage ?? config.discountValue);
      let usedQuantity = 0;
      let discount = 0;

      for (const line of lines) {
        const lineMatches = selectorMatchesUnit(
          {
            unitIndex: -1,
            lineIndex: -1,
            itemId: String(line.itemId),
            variant: line.variant,
            unitPrice: Number(line.unitPrice) || 0,
            lineTotal: Number(line.itemTotal) || 0,
          },
          target ? [target] : undefined,
        );
        if (!lineMatches) continue;

        for (const addon of line.addons ?? []) {
          if (!addonIds.has(String(addon.addonId))) continue;
          const remaining = Math.max(0, maxQuantity - usedQuantity);
          if (remaining <= 0) break;
          const quantity = Math.min(remaining, Math.max(1, addon.quantity));
          usedQuantity += quantity;
          discount += Number(addon.price) * quantity * (percent / 100);
        }
        if (usedQuantity >= maxQuantity) break;
      }

      calculation = {
        discount: roundMoney(Math.min(subtotal, discount)),
        label: type === "free_addon" ? "Free add-on" : `Add-on ${percent}% OFF`,
      };
      break;
    }

    case "spend_threshold_flat": {
      const threshold = positiveNumber(config.thresholdAmount);
      const basis = selectedBasisLines(lines, config);
      const basisSubtotal = collectionSubtotal(basis);
      if (basisSubtotal < threshold) {
        calculation = { discount: 0, label: `Spend ₹${Math.round(threshold)} to unlock` };
      } else {
        const discount = Math.min(basisSubtotal, positiveNumber(config.discountValue));
        calculation = {
          discount,
          label: `Spend ₹${Math.round(threshold)} → ₹${Math.round(discount)} OFF`,
        };
      }
      break;
    }

    case "spend_threshold_percentage": {
      const threshold = positiveNumber(config.thresholdAmount);
      const basis = selectedBasisLines(lines, config);
      const basisSubtotal = collectionSubtotal(basis);
      const percent = clampPercent(config.discountValue);
      calculation = basisSubtotal < threshold
        ? { discount: 0, label: `Spend ₹${Math.round(threshold)} to unlock` }
        : { discount: basisSubtotal * (percent / 100), label: `Spend ₹${Math.round(threshold)} → ${percent}% OFF` };
      break;
    }

    case "spend_threshold_free_item": {
      const threshold = positiveNumber(config.thresholdAmount);
      const basisSubtotal = collectionSubtotal(selectedBasisLines(lines, config));
      calculation = basisSubtotal < threshold
        ? { discount: 0, label: `Spend ₹${Math.round(threshold)} to unlock` }
        : {
            discount: 0,
            label: `Spend ₹${Math.round(threshold)} → Free item`,
            freeItemId: config.rewardItemId,
            freeQuantity: Math.max(1, positiveInteger(config.rewardQuantity, 1)),
            rewardVariant: config.rewardVariant,
          };
      break;
    }

    case "tiered_percentage":
    case "tiered_flat": {
      const basis = collectionSubtotal(selectedBasisLines(lines, config));
      const result = tierDiscount(type === "tiered_percentage" ? "percentage" : "flat", config.tiers ?? [], basis);
      calculation = {
        discount: result.discount,
        label: result.appliedTier
          ? `Tier ₹${Math.round(result.appliedTier)} → ${type === "tiered_flat" ? `₹${Math.round(result.discount)}` : `${Math.round(result.discount)}`} OFF`
          : "Tiered offer",
        appliedTier: result.appliedTier,
        freeItemId: result.freeItemId,
        freeQuantity: result.freeQuantity,
        rewardVariant: result.rewardVariant,
      };
      break;
    }

    default:
      calculation = { discount: 0, label: "" };
      break;
  }

  calculation.discount = capDiscount(
    calculation.discount,
    subtotal,
    config,
  );
  return calculation;
};

export { roundMoney };
