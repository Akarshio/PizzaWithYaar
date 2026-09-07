import {
  RestaurantDevice,
} from "./device.model.js";


// ============================================================
// REGISTER / REFRESH DEVICE
// ============================================================

export const registerRestaurantDevice =
  async (
    token: string,
    outletId: string,
  ) => {

    const normalizedToken =
      String(token ?? "").trim();

    if (
      !normalizedToken
    ) {
      throw new Error(
        "FCM token is required",
      );
    }

    const normalizedOutletId =
      String(outletId ?? "").trim();

    if (
      !normalizedOutletId
    ) {
      throw new Error(
        "Outlet is required",
      );
    }

    const now =
      new Date();

    const device =
      await RestaurantDevice.findOneAndUpdate(
        {
          token:
            normalizedToken,
        },

        {
          $set: {
            outletId:
              normalizedOutletId,

            platform:
              "android",

            active:
              true,

            lastSeenAt:
              now,
          },
        },

        {
          new:
            true,

          upsert:
            true,

          setDefaultsOnInsert:
            true,
        },
      );

    return device;
  };


// ============================================================
// UNREGISTER ONE DEVICE
//
// IMPORTANT:
// outletId is required so a manager from outlet A cannot
// accidentally deactivate the same token record while working
// against a different outlet.
// ============================================================

export const unregisterRestaurantDevice =
  async (
    token: string,
    outletId: string,
  ) => {

    const normalizedToken =
      String(token ?? "").trim();

    const normalizedOutletId =
      String(outletId ?? "").trim();

    if (
      !normalizedToken
    ) {
      throw new Error(
        "FCM token is required",
      );
    }

    if (
      !normalizedOutletId
    ) {
      throw new Error(
        "Outlet is required",
      );
    }

    return RestaurantDevice.findOneAndUpdate(
      {
        token:
          normalizedToken,

        outletId:
          normalizedOutletId,
      },

      {
        $set: {
          active:
            false,

          lastSeenAt:
            new Date(),
        },
      },

      {
        new:
          true,
      },
    );
  };


// ============================================================
// ACTIVE DEVICES
// ============================================================

export const getActiveOutletDevices =
  async (
    outletId: string,
  ) => {

    const normalizedOutletId =
      String(outletId ?? "").trim();

    if (
      !normalizedOutletId
    ) {
      return [];
    }

    return RestaurantDevice.find({
      outletId:
        normalizedOutletId,

      active:
        true,

      token: {
        $exists:
          true,

        $ne:
          "",
      },
    }).select(
      "_id token outletId platform active lastSeenAt",
    );
  };
