import type { PipelineStage, Types } from "mongoose";

/**
 * Counts only active MenuItems belonging to the requested outlet, grouped by
 * their exact MenuItem.category value. Group-key order is not used for display;
 * the final customer response is sorted from canonical MenuCategory.sortOrder.
 */
export const buildActiveMenuItemCategoryCountsPipeline = (
  outletId: Types.ObjectId,
): PipelineStage[] => [
  {
    $match: {
      outletId,
      active: true,
    },
  },
  {
    $group: {
      _id: "$category",
      activeProductCount: { $sum: 1 },
    },
  },
  { $sort: { _id: 1 } },
];

export type CustomerCategoryRecord = {
  _id: unknown;
  name: string;
  active: boolean;
  thumbnailUrl?: string | null;
  sortOrder?: number | null;
};

export type ActiveMenuItemCategoryCount = {
  _id: string;
  activeProductCount: number;
};

/**
 * Joins category-wise active product counts to the outlet's canonical active
 * MenuCategory records. A category is returned only when its active count is
 * positive. Exact names take priority; a normalized fallback is used only
 * when it resolves to one unambiguous canonical category record.
 */
export const buildCustomerMenuCategoryResponse = (
  categories: CustomerCategoryRecord[],
  activeProductCounts: ActiveMenuItemCategoryCount[],
) => {
  const normalize = (value: string) => value.trim().toLowerCase();
  const categoriesByExactName = new Map<string, CustomerCategoryRecord>();
  const categoriesByNormalizedName = new Map<string, CustomerCategoryRecord[]>();

  categories.forEach((category) => {
    if (category.active !== true) return;
    const name = category.name.trim();
    if (!name) return;

    if (!categoriesByExactName.has(name)) {
      categoriesByExactName.set(name, category);
    }

    const key = normalize(name);
    const matches = categoriesByNormalizedName.get(key) ?? [];
    matches.push(category);
    categoriesByNormalizedName.set(key, matches);
  });

  const seenCategoryIds = new Set<string>();
  const result: Array<{
    _id: string;
    name: string;
    active: true;
    thumbnailUrl: string | null;
  }> = [];

  activeProductCounts.forEach((entry) => {
    const menuName = typeof entry._id === "string" ? entry._id.trim() : "";
    const activeProductCount = Number(entry.activeProductCount ?? 0);
    if (!menuName || !Number.isFinite(activeProductCount) || activeProductCount <= 0) return;

    const normalizedMatches = categoriesByNormalizedName.get(normalize(menuName)) ?? [];
    const exactMatch = categoriesByExactName.get(menuName);
    const category = exactMatch ?? (normalizedMatches.length === 1 ? normalizedMatches[0] : undefined);
    if (!category || category.active !== true) return;

    const categoryId = String(category._id);
    if (seenCategoryIds.has(categoryId)) return;
    seenCategoryIds.add(categoryId);

    result.push({
      _id: categoryId,
      // Preserve the exact category string used by MenuItem/MenuScreen so the
      // existing category navigation resolver targets the visible section.
      name: menuName,
      active: true,
      thumbnailUrl:
        typeof category.thumbnailUrl === "string" && category.thumbnailUrl.trim()
          ? category.thumbnailUrl.trim()
          : null,
    });
  });

  // Sort the final, already-filtered canonical response. Doing this after the
  // category/count join ensures MenuItem aggregation order cannot override the
  // manually configured category order. Missing or invalid values always come
  // after explicit positive integers.
  const categoryById = new Map(
    categories.map((category) => [String(category._id), category] as const),
  );

  const compareCategoryNames = (leftName: string, rightName: string) => {
    const caseInsensitive = leftName.localeCompare(rightName, "en", {
      sensitivity: "base",
    });
    if (caseInsensitive !== 0) return caseInsensitive;
    return leftName.localeCompare(rightName, "en", { sensitivity: "variant" });
  };

  const hasValidSortOrder = (value: unknown): value is number =>
    typeof value === "number" && Number.isInteger(value) && value > 0;

  return result.sort((left, right) => {
    const leftCategory = categoryById.get(left._id);
    const rightCategory = categoryById.get(right._id);
    const leftSortOrder = leftCategory?.sortOrder;
    const rightSortOrder = rightCategory?.sortOrder;
    const leftHasSortOrder = hasValidSortOrder(leftSortOrder);
    const rightHasSortOrder = hasValidSortOrder(rightSortOrder);

    if (leftHasSortOrder && rightHasSortOrder && leftSortOrder !== rightSortOrder) {
      return leftSortOrder - rightSortOrder;
    }
    if (leftHasSortOrder !== rightHasSortOrder) {
      return leftHasSortOrder ? -1 : 1;
    }

    const leftName = leftCategory?.name.trim() || left.name;
    const rightName = rightCategory?.name.trim() || right.name;
    const byName = compareCategoryNames(leftName, rightName);
    if (byName !== 0) return byName;
    return left._id.localeCompare(right._id);
  });
};
