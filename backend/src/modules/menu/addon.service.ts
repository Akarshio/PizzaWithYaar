import { AddOn } from "./addon.model.js";

export const getAllAddOns = async () => {
  return await AddOn.find({ active: true }).sort({
    name: 1,
  });
};

export const getAddOnPrice = async (
  addOnName: string,
  size: string
): Promise<number> => {
  const addOn = await AddOn.findOne({
    name: {
      $regex: `^${addOnName}$`,
      $options: "i",
    },
    active: true,
  });

  if (!addOn) {
    throw new Error(`Add-on "${addOnName}" not found`);
  }

  const price =
    addOn.prices[size as keyof typeof addOn.prices];

  if (price === undefined) {
    throw new Error(
      `Price not available for "${addOnName}" with size "${size}"`
    );
  }

  return price;
};