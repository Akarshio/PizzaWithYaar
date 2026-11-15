import mongoose from "mongoose";

import { MenuItem } from "./menu.model.js";
import { AddOn } from "./addon.model.js";
import { MenuCategory } from "./category.model.js";
import { Order } from "../orders/order.model.js";
import { buildInitialGlobalProductKey, normalizeGlobalProductKey } from "./globalProductIdentity.js";
import {
  assertGlobalProductKeyNotConfirmedNotSold,
  invalidateNotOfferedConfirmationOnReactivation,
} from "./globalProductCoverage.service.js";
import {
  buildCustomerMenuAvailabilityFilter,
  shouldInvalidateNotOfferedOnReactivation,
} from "./globalProductCoverage.rules.js";

const toObjectId = (
  outletId: string | mongoose.Types.ObjectId
): mongoose.Types.ObjectId => {
  if (outletId instanceof mongoose.Types.ObjectId) {
    return outletId;
  }

  if (!mongoose.isValidObjectId(outletId)) {
    throw new Error("Invalid outlet ID");
  }

  return new mongoose.Types.ObjectId(outletId);
};

const normalize = (value: string) =>
  value.trim().toLowerCase();

const outletFilter = (
  outletId: string | mongoose.Types.ObjectId
) => ({
  outletId: toObjectId(outletId),
});


// ============================================================
// CUSTOMER / AGENT MENU
// IMPORTANT:
// Always scoped to one outlet.
// ============================================================

export const getAllMenuItems = async (
  outletId: string | mongoose.Types.ObjectId
) => {
  return await MenuItem.find(
    buildCustomerMenuAvailabilityFilter(toObjectId(outletId)),
  ).select("-globalProductKey").sort({
    category: 1,
    name: 1,
  });
};


// ============================================================
// ADMIN MENU
// If outletId is supplied, return that outlet.
// If omitted, owner/master admin can see all outlets.
// ============================================================

export const getAllMenuItemsAdmin = async (
  outletId?: string | mongoose.Types.ObjectId
) => {
  const filter = outletId
    ? outletFilter(outletId)
    : {};

  return await MenuItem.find(filter)
    .sort({
      category: 1,
      name: 1,
    });
};


// ============================================================
// GET ITEM PRICE
// Existing behavior, now outlet-scoped.
// ============================================================

export const getItemPrice = async (
  outletId: string | mongoose.Types.ObjectId,
  itemName: string,
  size: string
): Promise<number> => {

  const item =
    await MenuItem.findOne({
      ...outletFilter(outletId),
      name: {
        $regex: `^${itemName}$`,
        $options: "i",
      },
      active: true,
    });

  if (!item) {
    throw new Error(
      "Menu item not found"
    );
  }

  const variant =
    item.variants.find(
      (v) =>
        v.active !== false &&
        normalize(v.name) ===
        normalize(size)
    );

  if (!variant) {
    throw new Error(
      `Price not available for ${size}`
    );
  }

  return variant.price;
};


const escapeRegex = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const ensureMenuCategory = async (
  outletId: mongoose.Types.ObjectId,
  category: string,
) => {
  await MenuCategory.findOneAndUpdate(
    {
      outletId,
      name: { $regex: `^${escapeRegex(category)}$`, $options: "i" },
    },
    {
      $setOnInsert: {
        outletId,
        name: category,
        active: true,
      },
    },
    { upsert: true, new: true },
  );
};

const syncGlobalAddOns = async (
  outletId: mongoose.Types.ObjectId,
  addOns: MenuAddOnInput[],
) => {
  for (const addOn of addOns) {
    const name = addOn.name.trim();
    if (!name) continue;

    await AddOn.findOneAndUpdate(
      {
        outletId,
        name: { $regex: `^${escapeRegex(name)}$`, $options: "i" },
      },
      {
        $set: {
          prices: addOn.prices ?? {},
        },
        $setOnInsert: {
          outletId,
          name,
          active: true,
        },
      },
      { upsert: true, new: true },
    );
  }
};

// ============================================================
// ADMIN - CREATE MENU ITEM
// ============================================================

export interface MenuVariantInput {
  name: string;
  price: number;
  active?: boolean;
}

export interface MenuAddOnInput {
  name: string;
  active?: boolean;
  prices: {
    regular?: number;
    medium?: number;
    big?: number;
  };
}

export interface CreateMenuItemInput {
  outletId: string | mongoose.Types.ObjectId;
  globalProductKey?: string | null;
  name: string;
  category: string;
  description?: string;
  variants?: MenuVariantInput[];
  addOns?: MenuAddOnInput[];
  active?: boolean;
}


export const createMenuItem = async (
  input: CreateMenuItemInput
) => {

  const outletId =
    toObjectId(input.outletId);

  const name =
    input.name.trim();

  const category =
    input.category.trim();

  // A new item receives a deterministic initial identity when the Admin does
  // not supply an explicit shared key. Equivalent name/category values produce
  // the same initial key at different outlets. This is never recomputed later.
  const globalProductKey = normalizeGlobalProductKey(input.globalProductKey)
    ?? buildInitialGlobalProductKey(name, category);

  if (!name) {
    throw new Error(
      "Menu item name is required"
    );
  }

  if (!category) {
    throw new Error(
      "Category is required"
    );
  }

  const existing =
    await MenuItem.findOne({
      outletId,
      name: {
        $regex: `^${name}$`,
        $options: "i",
      },
    });

  if (existing) {
    throw new Error(
      `Menu item "${name}" already exists in this outlet`
    );
  }

  if (globalProductKey) {
    await assertGlobalProductKeyNotConfirmedNotSold(outletId, globalProductKey);
    const duplicateGlobalKey = await MenuItem.findOne({ outletId, globalProductKey }).select("_id").lean();
    if (duplicateGlobalKey) throw new Error(`Global product key "${globalProductKey}" is already assigned to another item in this outlet`);
  }

  await ensureMenuCategory(outletId, category);

  const normalizedAddOns = (input.addOns ?? []).map((addOn) => ({
    name: addOn.name.trim(),
    prices: addOn.prices ?? {},
    active: addOn.active !== false,
  }));

  await syncGlobalAddOns(outletId, normalizedAddOns);

  return await MenuItem.create({
    outletId,
    globalProductKey: globalProductKey ?? undefined,
    name,
    category,
    description:
      input.description?.trim() ?? "",
    variants:
      (input.variants ?? []).map((variant) => ({
        name: variant.name.trim(),
        price: variant.price,
        active: variant.active !== false,
      })),
    addOns:
      (input.addOns ?? []).map((addOn) => ({
        name: addOn.name.trim(),
        prices: addOn.prices ?? {},
        active: addOn.active !== false,
      })),
    active:
      input.active ?? true,
  });
};


// ============================================================
// ADMIN - UPDATE MENU ITEM
// ============================================================

export interface UpdateMenuItemInput {
  globalProductKey?: string | null;
  name?: string;
  category?: string;
  description?: string;
  variants?: MenuVariantInput[];
  addOns?: MenuAddOnInput[];
  active?: boolean;
}


export const updateMenuItem = async (
  outletId: string | mongoose.Types.ObjectId,
  id: string,
  input: UpdateMenuItemInput,
  adminId = "system",
) => {

  const outletObjectId =
    toObjectId(outletId);

  const updateData: Partial<{
    globalProductKey: string;
    name: string;
    category: string;
    description: string;
    variants: MenuVariantInput[];
    addOns: MenuAddOnInput[];
    active: boolean;
  }> = {};

  const currentItem = await MenuItem.findOne({ _id: id, outletId: outletObjectId })
    .select("globalProductKey active")
    .lean();
  if (!currentItem) throw new Error("Menu item not found in this outlet");
  if (input.globalProductKey !== undefined) {
    const requestedKey = normalizeGlobalProductKey(input.globalProductKey);
    const currentKey = currentItem.globalProductKey ?? null;
    if (currentKey && requestedKey !== currentKey) {
      throw new Error("A global product key cannot be changed or removed after assignment because coupons may depend on it");
    }
    if (requestedKey && !currentKey) {
      await assertGlobalProductKeyNotConfirmedNotSold(outletObjectId, requestedKey);
      const duplicateGlobalKey = await MenuItem.findOne({
        outletId: outletObjectId,
        globalProductKey: requestedKey,
        _id: { $ne: id },
      }).select("_id").lean();
      if (duplicateGlobalKey) throw new Error(`Global product key "${requestedKey}" is already assigned to another item in this outlet`);
      updateData.globalProductKey = requestedKey;
    }
  }

  if (
    typeof input.name ===
    "string"
  ) {
    updateData.name =
      input.name.trim();
  }

  if (
    typeof input.category ===
    "string"
  ) {
    updateData.category =
      input.category.trim();
  }

  if (
    typeof input.description ===
    "string"
  ) {
    updateData.description =
      input.description.trim();
  }

  if (
    Array.isArray(
      input.variants
    )
  ) {
    updateData.variants = input.variants.map((variant) => ({
      name: variant.name.trim(),
      price: variant.price,
      active: variant.active !== false,
    }));
  }

  if (
    Array.isArray(
      input.addOns
    )
  ) {
    updateData.addOns = input.addOns.map((addOn) => ({
      name: addOn.name.trim(),
      prices: addOn.prices ?? {},
      active: addOn.active !== false,
    }));
  }

  if (
    typeof input.active ===
    "boolean"
  ) {
    updateData.active =
      input.active;
  }

  if (
    typeof updateData.name ===
    "string"
  ) {
    const duplicate =
      await MenuItem.findOne({
        outletId: outletObjectId,
        _id: {
          $ne: id,
        },
        name: {
          $regex: `^${updateData.name}$`,
          $options: "i",
        },
      });

    if (duplicate) {
      throw new Error(
        `Menu item "${updateData.name}" already exists in this outlet`
      );
    }
  }

  if (typeof updateData.category === "string") {
    await ensureMenuCategory(outletObjectId, updateData.category);
  }

  if (Array.isArray(updateData.addOns)) {
    await syncGlobalAddOns(outletObjectId, updateData.addOns);
  }

  const item =
    await MenuItem.findOneAndUpdate(
      {
        _id: id,
        outletId: outletObjectId,
      },
      {
        $set: updateData,
      },
      {
        new: true,
        runValidators: true,
      }
    );

  if (!item) {
    throw new Error(
      "Menu item not found in this outlet"
    );
  }

  if (shouldInvalidateNotOfferedOnReactivation({
    previousActive: currentItem.active,
    nextActive: updateData.active === true,
    globalProductKey: currentItem.globalProductKey,
  })) {
    try {
      await invalidateNotOfferedConfirmationOnReactivation({
        outletId: outletObjectId,
        menuItemId: item._id.toString(),
        globalProductKey: currentItem.globalProductKey!,
        menuItemName: item.name,
        adminId,
      });
    } catch (error) {
      throw new Error(
        `MenuItem was activated, but its previous Not Offered confirmation could not be invalidated. All Outlets coupon coverage remains blocked until Owner review. ${error instanceof Error ? error.message : ""}`.trim(),
      );
    }
  }

  return item;
};


// ============================================================
// ADMIN - TOGGLE ACTIVE
// ============================================================

export const toggleMenuItemActive =
  async (
    outletId: string | mongoose.Types.ObjectId,
    id: string,
    active: boolean,
    adminId = "system",
  ) => {

    const outletObjectId = toObjectId(outletId);
    const currentItem = await MenuItem.findOne({ _id: id, outletId: outletObjectId })
      .select("globalProductKey active")
      .lean();
    if (!currentItem) throw new Error("Menu item not found in this outlet");

    const item =
      await MenuItem.findOneAndUpdate(
        {
          _id: id,
          outletId: outletObjectId,
        },
        {
          $set: {
            active,
          },
        },
        {
          new: true,
          runValidators: true,
        }
      );

    if (!item) {
      throw new Error(
        "Menu item not found in this outlet"
      );
    }

    if (shouldInvalidateNotOfferedOnReactivation({
      previousActive: currentItem.active,
      nextActive: active,
      globalProductKey: currentItem.globalProductKey,
    })) {
      try {
        await invalidateNotOfferedConfirmationOnReactivation({
          outletId: outletObjectId,
          menuItemId: item._id.toString(),
          globalProductKey: currentItem.globalProductKey!,
          menuItemName: item.name,
          adminId,
        });
      } catch (error) {
        throw new Error(
          `MenuItem was activated, but its previous Not Offered confirmation could not be invalidated. All Outlets coupon coverage remains blocked until Owner review. ${error instanceof Error ? error.message : ""}`.trim(),
        );
      }
    }

    return item;
  };


/**
 * CUSTOMER HOME - POPULAR MENU
 *
 * Read-only aggregation.
 * Only completed + paid orders are used.
 * Existing order/payment flows are untouched.
 */
export const getPopularMenuItems = async (
  outletId: string | mongoose.Types.ObjectId,
  limit = 6
) => {
  const outletObjectId = toObjectId(outletId);

  const safeLimit = Math.min(
    Math.max(Number(limit) || 6, 1),
    12
  );

  const popularity = await Order.aggregate([
    {
      $match: {
        outletId: outletObjectId,
        orderStatus: "completed",
        paymentStatus: "paid",
      },
    },
    {
      $unwind: "$items",
    },
    {
      $group: {
        _id: "$items.itemId",
        totalQuantity: {
          $sum: "$items.quantity",
        },
      },
    },
    {
      $sort: {
        totalQuantity: -1,
      },
    },
    {
      $limit: safeLimit,
    },
  ]);

  if (popularity.length === 0) {
    return [];
  }

  const itemIds = popularity.map(
    (item) => item._id
  );

  const menuItems = await MenuItem.find({
    _id: { $in: itemIds },
    outletId: outletObjectId,
    active: true,
  }).select("-globalProductKey");

  const itemMap = new Map(
    menuItems.map((item) => [
      String(item._id),
      item,
    ])
  );

  return popularity
    .map((entry) => {
      const item = itemMap.get(
        String(entry._id)
      );

      if (!item) {
        return null;
      }

      return {
        ...item.toObject(),
        popularity: {
          totalQuantity: entry.totalQuantity,
        },
      };
    })
    .filter(
      (
        item
      ): item is NonNullable<typeof item> =>
        item !== null
    );
};

/**
 * CUSTOMER HOME - RECENTLY ADDED
 *
 * Returns the newest active items for one outlet.
 * Read-only; existing menu/order flows are untouched.
 */
export const getRecentMenuItems = async (
  outletId: string | mongoose.Types.ObjectId,
  limit = 6
) => {
  const outletObjectId = toObjectId(outletId);

  const safeLimit = Math.min(
    Math.max(Number(limit) || 6, 1),
    12
  );

  return await MenuItem.find({
    outletId: outletObjectId,
    active: true,
  }).select("-globalProductKey")
    .sort({
      createdAt: -1,
      _id: -1,
    })
    .limit(safeLimit);
};
export const toggleMenuVariantActive = async (
  outletId: string | mongoose.Types.ObjectId,
  id: string,
  variantName: string,
  active: boolean,
) => {
  const item = await MenuItem.findOne({
    _id: id,
    outletId: toObjectId(outletId),
  });
  if (!item) throw new Error("Menu item not found in this outlet");

  const variant = item.variants.find(
    (candidate) => normalize(candidate.name) === normalize(variantName),
  );
  if (!variant) throw new Error("Variant not found in this menu item");

  variant.active = active;
  await item.save();
  return item;
};

export const toggleMenuAddOnActive = async (
  outletId: string | mongoose.Types.ObjectId,
  id: string,
  addOnName: string,
  active: boolean,
) => {
  const item = await MenuItem.findOne({
    _id: id,
    outletId: toObjectId(outletId),
  });
  if (!item) throw new Error("Menu item not found in this outlet");

  const addOn = item.addOns.find(
    (candidate) => normalize(candidate.name) === normalize(addOnName),
  );
  if (!addOn) throw new Error("Add-on is not configured for this menu item");

  addOn.active = active;
  await item.save();
  return item;
};

