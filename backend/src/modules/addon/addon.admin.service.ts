import mongoose from "mongoose";

import { AddOn } from "../menu/addon.model.js";

const toObjectId = (
  value: string,
): mongoose.Types.ObjectId => {
  if (!mongoose.isValidObjectId(value)) {
    throw new Error("Invalid outlet ID");
  }

  return new mongoose.Types.ObjectId(value);
};

export interface AdminAddOnInput {
  outletId: string;
  name: string;
  prices?: {
    regular?: number;
    medium?: number;
    big?: number;
  };
  active?: boolean;
}

const validatePrices = (
  prices: AdminAddOnInput["prices"],
) => {
  if (!prices) {
    return;
  }

  for (const [size, value] of Object.entries(prices)) {
    if (value !== undefined && (!Number.isFinite(value) || value < 0)) {
      throw new Error(`Invalid ${size} add-on price`);
    }
  }
};

// ============================================================
// GET ADMIN ADD-ONS
// Returns active + inactive add-ons for one outlet.
// ============================================================
export const getAdminAddOns = async (
  outletId: string,
) => {
  return AddOn.find({
    outletId: toObjectId(outletId),
  }).sort({ name: 1 });
};

// ============================================================
// CREATE
// ============================================================
export const createAdminAddOn = async (
  input: AdminAddOnInput,
) => {
  const name = input.name?.trim();

  if (!name) {
    throw new Error("Add-on name is required");
  }

  validatePrices(input.prices);

  const outletObjectId = toObjectId(input.outletId);

  const existing = await AddOn.findOne({
    outletId: outletObjectId,
    name: {
      $regex: `^${name}$`,
      $options: "i",
    },
  });

  if (existing) {
    throw new Error(
      `Add-on "${name}" already exists in this outlet`,
    );
  }

  return AddOn.create({
    outletId: outletObjectId,
    name,
    prices: input.prices ?? {},
    active: input.active ?? true,
  });
};

// ============================================================
// UPDATE
// ============================================================
export const updateAdminAddOn = async (
  id: string,
  input: Partial<AdminAddOnInput>,
) => {
  if (!mongoose.isValidObjectId(id)) {
    throw new Error("Invalid add-on ID");
  }

  if (input.prices !== undefined) {
    validatePrices(input.prices);
  }

  const updateData: Record<string, unknown> = {};

  if (typeof input.name === "string") {
    const name = input.name.trim();

    if (!name) {
      throw new Error("Add-on name is required");
    }

    const duplicate = await AddOn.findOne({
      _id: { $ne: id },
      outletId: toObjectId(input.outletId ?? ""),
      name: {
        $regex: `^${name}$`,
        $options: "i",
      },
    });

    if (duplicate) {
      throw new Error(
        `Add-on "${name}" already exists in this outlet`,
      );
    }

    updateData.name = name;
  }

  if (input.prices !== undefined) {
    updateData.prices = input.prices;
  }

  if (typeof input.active === "boolean") {
    updateData.active = input.active;
  }

  if (Object.keys(updateData).length === 0) {
    throw new Error("Nothing to update");
  }

  const filter: Record<string, unknown> = {
    _id: id,
  };

  if (input.outletId) {
    filter.outletId = toObjectId(input.outletId);
  }

  const addOn = await AddOn.findOneAndUpdate(
    filter,
    { $set: updateData },
    {
      new: true,
      runValidators: true,
    },
  );

  if (!addOn) {
    throw new Error("Add-on not found");
  }

  return addOn;
};

// ============================================================
// TOGGLE ACTIVE / INACTIVE
// ============================================================
export const toggleAdminAddOn = async (
  id: string,
  active: boolean,
  outletId?: string | null,
) => {
  if (!mongoose.isValidObjectId(id)) {
    throw new Error("Invalid add-on ID");
  }

  const filter: Record<string, unknown> = {
    _id: id,
  };

  if (outletId) {
    filter.outletId = toObjectId(outletId);
  }

  const addOn = await AddOn.findOneAndUpdate(
    filter,
    {
      $set: {
        active,
      },
    },
    {
      new: true,
      runValidators: true,
    },
  );

  if (!addOn) {
    throw new Error("Add-on not found");
  }

  return addOn;
};