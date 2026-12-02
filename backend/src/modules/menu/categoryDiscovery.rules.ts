import type { PipelineStage, Types } from "mongoose";

/**
 * Counts only active MenuItems belonging to the requested outlet, grouped by
 * their exact MenuItem.category value. Sorting the group key mirrors the
 * customer Menu endpoint's category ordering.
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

  return result;
};
