import mongoose from "mongoose";

import { MenuItem } from "./menu.model.js";
import { Order } from "../orders/order.model.js";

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
  return await MenuItem.find({
    ...outletFilter(outletId),
    active: true,
  }).sort({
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


// ============================================================
// ADMIN - CREATE MENU ITEM
// ============================================================

export interface MenuVariantInput {
  name: string;
  price: number;
}

export interface MenuAddOnInput {
  name: string;
  prices: {
    regular?: number;
    medium?: number;
    big?: number;
  };
}

export interface CreateMenuItemInput {
  outletId: string | mongoose.Types.ObjectId;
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

  return await MenuItem.create({
    outletId,
    name,
    category,
    description:
      input.description?.trim() ?? "",
    variants:
      input.variants ?? [],
    addOns:
      input.addOns ?? [],
    active:
      input.active ?? true,
  });
};


// ============================================================
// ADMIN - UPDATE MENU ITEM
// ============================================================

export interface UpdateMenuItemInput {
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
  input: UpdateMenuItemInput
) => {

  const outletObjectId =
    toObjectId(outletId);

  const updateData: Partial<{
    name: string;
    category: string;
    description: string;
    variants: MenuVariantInput[];
    addOns: MenuAddOnInput[];
    active: boolean;
  }> = {};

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
    updateData.variants =
      input.variants;
  }

  if (
    Array.isArray(
      input.addOns
    )
  ) {
    updateData.addOns =
      input.addOns;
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

  return item;
};


// ============================================================
// ADMIN - TOGGLE ACTIVE
// ============================================================

export const toggleMenuItemActive =
  async (
    outletId: string | mongoose.Types.ObjectId,
    id: string,
    active: boolean
  ) => {

    const item =
      await MenuItem.findOneAndUpdate(
        {
          _id: id,
          outletId:
            toObjectId(outletId),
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
  });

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
  })
    .sort({
      createdAt: -1,
      _id: -1,
    })
    .limit(safeLimit);
};
