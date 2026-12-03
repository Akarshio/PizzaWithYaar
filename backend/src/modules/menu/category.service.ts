import mongoose from "mongoose";
import { MenuCategory } from "./category.model.js";
import { MenuItem } from "./menu.model.js";
import {
  buildActiveMenuItemCategoryCountsPipeline,
  buildCustomerMenuCategoryResponse,
  type ActiveMenuItemCategoryCount,
  type CustomerCategoryRecord,
} from "./categoryDiscovery.rules.js";

const toObjectId = (value: string | mongoose.Types.ObjectId) => {
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (!mongoose.isValidObjectId(value)) throw new Error("Invalid outlet ID");
  return new mongoose.Types.ObjectId(value);
};

const normalize = (value: string) => value.trim().toLowerCase();
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const ensureCategoriesForLegacyItems = async (outletId: mongoose.Types.ObjectId) => {
  const names = await MenuItem.distinct("category", { outletId });
  const cleaned = names
    .filter((name): name is string => typeof name === "string" && name.trim().length > 0)
    .map((name) => name.trim());

  if (cleaned.length === 0) return;

  const existing = await MenuCategory.find({ outletId }).select("name").lean();
  const existingNames = new Set(existing.map((item) => normalize(item.name)));
  const missing = cleaned.filter((name) => !existingNames.has(normalize(name)));

  if (missing.length > 0) {
    await MenuCategory.insertMany(
      missing.map((name) => ({ outletId, name, active: true })),
      { ordered: false },
    ).catch(() => undefined);
  }
};

export interface MenuCategorySummary {
  _id: string;
  name: string;
  active: boolean;
  itemCount: number;
}

export const getAdminCategories = async (outletId: string) => {
  const outletObjectId = toObjectId(outletId);
  await ensureCategoriesForLegacyItems(outletObjectId);

  const [categories, counts] = await Promise.all([
    MenuCategory.find({ outletId: outletObjectId }).sort({ name: 1 }).lean(),
    MenuItem.aggregate([
      { $match: { outletId: outletObjectId } },
      {
        $group: {
          _id: "$category",
          count: { $sum: 1 },
        },
      },
    ]),
  ]);

  const countMap = new Map(
    counts.map((entry) => [normalize(String(entry._id ?? "")), Number(entry.count ?? 0)]),
  );

  return categories.map((category) => ({
    _id: String(category._id),
    name: category.name,
    active: category.active !== false,
    itemCount: countMap.get(normalize(category.name)) ?? 0,
  })) satisfies MenuCategorySummary[];
};

/**
 * Customer Home discovery categories for one selected outlet.
 *
 * 1. Load only categories explicitly marked active=true.
 * 2. Aggregate only MenuItems explicitly marked active=true for that outlet.
 * 3. Return only category records with an active product count greater than 0.
 * 4. Keep canonical MenuCategory identity and thumbnail metadata.
 * 5. Apply optional numeric sortOrder ascending, with missing values last and
 *    category name as the deterministic tie-breaker.
 */
export const getCustomerMenuCategories = async (outletId: string) => {
  const outletObjectId = toObjectId(outletId);
  await ensureCategoriesForLegacyItems(outletObjectId);

  const [categories, activeProductCounts] = await Promise.all([
    MenuCategory.find({
      outletId: outletObjectId,
      active: true,
    })
      .select("_id name active thumbnailUrl sortOrder")
      .lean(),
    MenuItem.aggregate<ActiveMenuItemCategoryCount>(
      buildActiveMenuItemCategoryCountsPipeline(outletObjectId),
    ),
  ]);

  return buildCustomerMenuCategoryResponse(
    categories as CustomerCategoryRecord[],
    activeProductCounts,
  );
};

export const createAdminCategory = async (input: {
  outletId: string;
  name: string;
}) => {
  const outletId = toObjectId(input.outletId);
  const name = input.name.trim();
  if (!name) throw new Error("Category name is required");

  const existing = await MenuCategory.findOne({
    outletId,
    name: { $regex: `^${escapeRegex(name)}$`, $options: "i" },
  });

  if (existing) throw new Error(`Category "${name}" already exists in this outlet`);

  return MenuCategory.create({ outletId, name, active: true });
};
