import {
  RestaurantDevice,
} from "./device.model.js";

export const registerRestaurantDevice =
  async (
    token: string,
    outletId: string,
  ) => {
    const normalizedToken =
      token.trim();

    if (!normalizedToken) {
      throw new Error(
        "FCM token is required",
      );
    }

    if (!outletId?.trim()) {
      throw new Error(
        "Outlet is required",
      );
    }

    return RestaurantDevice.findOneAndUpdate(
      {
        token: normalizedToken,
      },
      {
        $set: {
          outletId,
          platform: "android",
          active: true,
          lastSeenAt: new Date(),
        },
      },
      {
        new: true,
        upsert: true,
        setDefaultsOnInsert: true,
      },
    );
  };

export const unregisterRestaurantDevice =
  async (token: string) => {
    return RestaurantDevice.findOneAndUpdate(
      {
        token: token.trim(),
      },
      {
        $set: {
          active: false,
          lastSeenAt: new Date(),
        },
      },
      {
        new: true,
      },
    );
  };

export const getActiveOutletDevices =
  async (outletId: string) => {
    return RestaurantDevice.find({
      outletId,
      active: true,
    }).select("token");
  };