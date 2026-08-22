import mongoose from "mongoose";

import { AddOn } from "./addon.model.js";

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

export const getAllAddOns = async (
  outletId: string | mongoose.Types.ObjectId
) => {
  return await AddOn.find({
    outletId:
      toObjectId(outletId),
    active: true,
  }).sort({
    name: 1,
  });
};

export const getAddOnPrice = async (
  outletId: string | mongoose.Types.ObjectId,
  addOnName: string,
  size: string
): Promise<number> => {
  const addOn =
    await AddOn.findOne({
      outletId:
        toObjectId(outletId),
      name: {
        $regex: `^${addOnName}$`,
        $options: "i",
      },
      active: true,
    });

  if (!addOn) {
    throw new Error(
      `Add-on "${addOnName}" not found`
    );
  }

  const price =
    addOn.prices[
      size as keyof typeof addOn.prices
    ];

  if (price === undefined) {
    throw new Error(
      `Price not available for "${addOnName}" with size "${size}"`
    );
  }

  return price;
};
