import { MenuItem } from "./menu.model.js";


// ============================================================
// CUSTOMER / AGENT MENU
// IMPORTANT:
// Keep active-only behavior.
// Agent continues using this.
// ============================================================

export const getAllMenuItems = async () => {
  return await MenuItem.find({
    active: true,
  }).sort({
    category: 1,
    name: 1,
  });
};


// ============================================================
// ADMIN MENU
// Includes active + inactive items
// ============================================================

export const getAllMenuItemsAdmin = async () => {
  return await MenuItem.find({})
    .sort({
      category: 1,
      name: 1,
    });
};


// ============================================================
// GET ITEM PRICE
// Existing agent/customer behavior
// ============================================================

export const getItemPrice = async (
  itemName: string,
  size: string
): Promise<number> => {

  const item =
    await MenuItem.findOne({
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
        v.name.toLowerCase() ===
        size.toLowerCase()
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
      name: {
        $regex: `^${name}$`,
        $options: "i",
      },
    });

  if (existing) {
    throw new Error(
      `Menu item "${name}" already exists`
    );
  }


  return await MenuItem.create({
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
  id: string,
  input: UpdateMenuItemInput
) => {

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


  return await MenuItem.findByIdAndUpdate(
    id,
    {
      $set: updateData,
    },
    {
      new: true,
      runValidators: true,
    }
  ).then((item) => {

    if (!item) {
      throw new Error(
        "Menu item not found"
      );
    }

    return item;
  });
};


// ============================================================
// ADMIN - TOGGLE ACTIVE
// ============================================================

export const toggleMenuItemActive =
  async (
    id: string,
    active: boolean
  ) => {

    const item =
      await MenuItem.findByIdAndUpdate(
        id,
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
        "Menu item not found"
      );
    }

    return item;
  };