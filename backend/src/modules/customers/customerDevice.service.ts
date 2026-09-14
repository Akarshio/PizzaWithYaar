import mongoose from "mongoose";
import { CustomerDevice } from "./customerDevice.model.js";

const toObjectId = (value: string): mongoose.Types.ObjectId => {
  const text = String(value ?? "").trim();
  if (!mongoose.isValidObjectId(text)) {
    throw new Error("Invalid customer ID");
  }
  return new mongoose.Types.ObjectId(text);
};

export const registerCustomerDevice = async (
  customerId: string,
  token: string,
  platform: "android" | "ios",
) => {
  const normalizedToken = String(token ?? "").trim();
  if (!normalizedToken) {
    throw new Error("FCM token is required");
  }

  const customerObjectId = toObjectId(customerId);
  const now = new Date();

  return CustomerDevice.findOneAndUpdate(
    { token: normalizedToken },
    {
      $set: {
        customerId: customerObjectId,
        platform,
        active: true,
        lastSeenAt: now,
      },
    },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
    },
  );
};

export const unregisterCustomerDevice = async (
  customerId: string,
  token: string,
) => {
  const normalizedToken = String(token ?? "").trim();
  if (!normalizedToken) {
    throw new Error("FCM token is required");
  }

  const customerObjectId = toObjectId(customerId);

  return CustomerDevice.findOneAndUpdate(
    {
      token: normalizedToken,
      customerId: customerObjectId,
    },
    {
      $set: {
        active: false,
        lastSeenAt: new Date(),
      },
    },
    { new: true },
  );
};
