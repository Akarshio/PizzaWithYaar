import mongoose from "mongoose";

import {
  Outlet,
} from "./outlet.model.js";


// ============================================================
// DELIVERY SCHEDULE
// ============================================================

export interface OutletDeliverySlotInput {
  startTime: string;
  endTime: string;
  deliveryRangeKm?: number;
}

export type OutletDeliveryDay =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

export type OutletDeliveryScheduleInput = Record<
  OutletDeliveryDay,
  OutletDeliverySlotInput[]
>;

const DELIVERY_DAYS: OutletDeliveryDay[] = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
];

const TIME_PATTERN =
  /^(?:[01]\d|2[0-3]):[0-5]\d$/;

const timeToMinutes = (time: string): number => {
  const [hours, minutes] =
    time.split(":").map(Number);

  return hours * 60 + minutes;
};

const normalizeDeliverySchedule = (
  schedule: unknown,
): OutletDeliveryScheduleInput => {
  if (
    !schedule ||
    typeof schedule !== "object" ||
    Array.isArray(schedule)
  ) {
    throw new Error(
      "deliverySchedule must be an object",
    );
  }

  const source =
    schedule as Record<string, unknown>;

  const unknownDay =
    Object.keys(source).find(
      (key) =>
        !DELIVERY_DAYS.includes(
          key as OutletDeliveryDay,
        ),
    );

  if (unknownDay) {
    throw new Error(
      `Invalid delivery schedule day: ${unknownDay}`,
    );
  }

  const normalized =
    {} as OutletDeliveryScheduleInput;

  for (const day of DELIVERY_DAYS) {
    const rawSlots = source[day];

    if (rawSlots === undefined) {
      normalized[day] = [];
      continue;
    }

    if (!Array.isArray(rawSlots)) {
      throw new Error(
        `${day} schedule must be an array`,
      );
    }

    const slots = rawSlots.map(
      (rawSlot, index) => {
        if (
          !rawSlot ||
          typeof rawSlot !== "object" ||
          Array.isArray(rawSlot)
        ) {
          throw new Error(
            `${day} slot ${index + 1} must be an object`,
          );
        }

        const slot =
          rawSlot as Record<string, unknown>;

        const startTime =
          typeof slot.startTime === "string"
            ? slot.startTime.trim()
            : "";

        const endTime =
          typeof slot.endTime === "string"
            ? slot.endTime.trim()
            : "";

        const hasRange =
          Object.prototype.hasOwnProperty.call(
            slot,
            "deliveryRangeKm",
          );

        const deliveryRangeKm =
          hasRange &&
          slot.deliveryRangeKm !== undefined
            ? Number(slot.deliveryRangeKm)
            : undefined;

        if (
          !TIME_PATTERN.test(startTime) ||
          !TIME_PATTERN.test(endTime)
        ) {
          throw new Error(
            `${day} slot ${index + 1} must use HH:mm time`,
          );
        }

        if (
          timeToMinutes(startTime) >=
          timeToMinutes(endTime)
        ) {
          throw new Error(
            `${day} slot ${index + 1} start time must be before end time`,
          );
        }

        if (
          deliveryRangeKm !== undefined &&
          (
            !Number.isFinite(deliveryRangeKm) ||
            deliveryRangeKm <= 0
          )
        ) {
          throw new Error(
            `${day} slot ${index + 1} delivery range must be greater than 0 km`,
          );
        }

        return {
          startTime,
          endTime,
          ...(deliveryRangeKm !== undefined
            ? { deliveryRangeKm }
            : {}),
        };
      },
    );

    const sorted =
      [...slots].sort(
        (a, b) =>
          timeToMinutes(a.startTime) -
          timeToMinutes(b.startTime),
      );

    for (
      let index = 1;
      index < sorted.length;
      index += 1
    ) {
      if (
        timeToMinutes(
          sorted[index - 1].endTime,
        ) >
        timeToMinutes(
          sorted[index].startTime,
        )
      ) {
        throw new Error(
          `${day} delivery slots cannot overlap`,
        );
      }
    }

    normalized[day] = sorted;
  }

  return normalized;
};

export const setOutletDeliverySchedule =
  async (
    outletId: string,
    schedule: unknown,
  ) => {
    if (
      !mongoose.isValidObjectId(outletId)
    ) {
      throw new Error(
        "Invalid outlet ID",
      );
    }

    const normalizedSchedule =
      normalizeDeliverySchedule(schedule);

    const outlet =
      await Outlet.findByIdAndUpdate(
        outletId,
        {
          $set: {
            deliverySchedule:
              normalizedSchedule,
          },
        },
        {
          new: true,
          runValidators: true,
        },
      );

    if (!outlet) {
      throw new Error(
        "Outlet not found",
      );
    }

    return outlet;
  };

// ============================================================
// LOCATION INPUT
// ============================================================

export interface OutletLocationInput {
  address?: string;
  latitude?: number;
  longitude?: number;
}


// ============================================================
// UPDATE OUTLET INPUT
// ============================================================

export interface UpdateOutletInput {
  code?: string;
  name?: string;
  isMain?: boolean;
  location?: OutletLocationInput | null;
}


// ============================================================
// LOCATION NORMALIZATION
// ============================================================

const normalizeLocation = (
  location?: OutletLocationInput | null
) => {
  if (
    location === null ||
    location === undefined
  ) {
    return undefined;
  }

  const address =
    typeof location.address === "string"
      ? location.address.trim()
      : undefined;

  const latitude =
    location.latitude;

  const longitude =
    location.longitude;

  if (
    address === undefined &&
    latitude === undefined &&
    longitude === undefined
  ) {
    return undefined;
  }

  if (
    latitude !== undefined &&
    (
      typeof latitude !== "number" ||
      !Number.isFinite(latitude) ||
      latitude < -90 ||
      latitude > 90
    )
  ) {
    throw new Error(
      "Latitude must be a number between -90 and 90"
    );
  }

  if (
    longitude !== undefined &&
    (
      typeof longitude !== "number" ||
      !Number.isFinite(longitude) ||
      longitude < -180 ||
      longitude > 180
    )
  ) {
    throw new Error(
      "Longitude must be a number between -180 and 180"
    );
  }

  // Coordinates should be supplied together.
  if (
    (
      latitude !== undefined &&
      longitude === undefined
    ) ||
    (
      latitude === undefined &&
      longitude !== undefined
    )
  ) {
    throw new Error(
      "Latitude and longitude must be provided together"
    );
  }

  return {
    ...(address !== undefined
      ? {
          address,
        }
      : {}),

    ...(latitude !== undefined
      ? {
          latitude,
          longitude,
        }
      : {}),
  };
};


// ============================================================
// CREATE OUTLET
// ============================================================

export const createOutlet =
  async (
    code: string,
    name: string,
    location?: OutletLocationInput,
    isMain = false,
  ) => {

    const normalizedCode =
      code
        .trim()
        .toUpperCase();

    const normalizedName =
      name.trim();

    if (!normalizedCode) {
      throw new Error(
        "Outlet code is required"
      );
    }

    if (!normalizedName) {
      throw new Error(
        "Outlet name is required"
      );
    }

    if (
      !/^[A-Z0-9_-]+$/.test(
        normalizedCode
      )
    ) {
      throw new Error(
        "Outlet code may contain only letters, numbers, hyphens and underscores"
      );
    }

    const normalizedLocation =
      normalizeLocation(
        location
      );

    const existing =
      await Outlet.findOne({
        code:
          normalizedCode,
      });

    if (existing) {
      throw new Error(
        `Outlet code "${normalizedCode}" already exists`
      );
    }

    if (isMain) {
      await Outlet.updateMany(
        { isMain: true },
        { $set: { isMain: false } },
      );
    }

    return await Outlet.create({
      code:
        normalizedCode,

      name:
        normalizedName,

      isMain: Boolean(isMain),

      active:
        true,

      ...(normalizedLocation
        ? {
            location:
              normalizedLocation,
          }
        : {}),
    });
  };


// ============================================================
// GET ALL OUTLETS
// ============================================================

export const getAllOutlets =
  async () => {

    return await Outlet.find({})
      .sort({
        createdAt: 1,
      });
  };


// ============================================================
// GET OUTLET BY ID
// ============================================================

export const getOutletById =
  async (
    outletId: string
  ) => {

    if (
      !mongoose.isValidObjectId(
        outletId
      )
    ) {
      throw new Error(
        "Invalid outlet ID"
      );
    }

    const outlet =
      await Outlet.findById(
        outletId
      );

    if (!outlet) {
      throw new Error(
        "Outlet not found"
      );
    }

    return outlet;
  };


// ============================================================
// UPDATE OUTLET
//
// OWNER ONLY
//
// Code/name/location can be updated.
// Outlet cannot be reassigned through this function because
// outlet _id itself is the identity.
// ============================================================

export const updateOutlet =
  async (
    outletId: string,
    input: UpdateOutletInput
  ) => {

    if (
      !mongoose.isValidObjectId(
        outletId
      )
    ) {
      throw new Error(
        "Invalid outlet ID"
      );
    }

    const updateData: {
      code?: string;
      name?: string;
      isMain?: boolean;
      location?: OutletLocationInput;
    } = {};

    // --------------------------------------------------------
    // CODE
    // --------------------------------------------------------

    if (
      typeof input.code ===
      "string"
    ) {
      const normalizedCode =
        input.code
          .trim()
          .toUpperCase();

      if (!normalizedCode) {
        throw new Error(
          "Outlet code cannot be empty"
        );
      }

      if (
        !/^[A-Z0-9_-]+$/.test(
          normalizedCode
        )
      ) {
        throw new Error(
          "Outlet code may contain only letters, numbers, hyphens and underscores"
        );
      }

      const duplicate =
        await Outlet.findOne({
          code:
            normalizedCode,

          _id: {
            $ne:
              outletId,
          },
        });

      if (duplicate) {
        throw new Error(
          `Outlet code "${normalizedCode}" already exists`
        );
      }

      updateData.code =
        normalizedCode;
    }

    // --------------------------------------------------------
    // MAIN OUTLET
    // --------------------------------------------------------

    if (input.isMain !== undefined) {
      updateData.isMain = Boolean(input.isMain);
    }

    // --------------------------------------------------------
    // NAME
    // --------------------------------------------------------

    if (
      typeof input.name ===
      "string"
    ) {
      const normalizedName =
        input.name.trim();

      if (!normalizedName) {
        throw new Error(
          "Outlet name cannot be empty"
        );
      }

      updateData.name =
        normalizedName;
    }

    // --------------------------------------------------------
    // LOCATION
    // --------------------------------------------------------

    if (
      input.location !==
      undefined
    ) {
      const normalizedLocation =
        normalizeLocation(
          input.location
        );

      if (
        input.location === null
      ) {
        updateData.location =
          undefined;
      } else if (
        normalizedLocation
      ) {
        updateData.location =
          normalizedLocation;
      }
    }

    if (
      Object.keys(
        updateData
      ).length === 0
    ) {
      throw new Error(
        "At least one outlet field must be provided"
      );
    }

    // --------------------------------------------------------
    // UPDATE
    // --------------------------------------------------------

    const updateOperation: Record<
      string,
      unknown
    > = {
      $set: {},
    };

    const setData =
      updateOperation.$set as Record<
        string,
        unknown
      >;

    if (
      updateData.code !==
      undefined
    ) {
      setData.code =
        updateData.code;
    }

    if (
      updateData.name !==
      undefined
    ) {
      setData.name =
        updateData.name;
    }

    if (
      updateData.isMain !==
      undefined
    ) {
      setData.isMain =
        updateData.isMain;
    }

    if (
      updateData.location !==
      undefined
    ) {
      setData.location =
        updateData.location;
    }

    // Explicit null clears the location.
    if (
      input.location === null
    ) {
      delete setData.location;

      updateOperation.$unset = {
        location: 1,
      };
    }

    if (updateData.isMain === true) {
      await Outlet.updateMany(
        {
          isMain: true,
          _id: { $ne: outletId },
        },
        { $set: { isMain: false } },
      );
    }

    const outlet =
      await Outlet.findByIdAndUpdate(
        outletId,
        updateOperation,
        {
          new: true,
          runValidators: true,
        }
      );

    if (!outlet) {
      throw new Error(
        "Outlet not found"
      );
    }

    return outlet;
  };


// ============================================================
// UPDATE OUTLET DELIVERY STATUS
//
// Separate from `active`: this controls whether the outlet is
// currently accepting customer delivery orders.
// OWNER ONLY (enforced by outlet.routes.ts)
// ============================================================

export const setOutletDeliveryStatus =
  async (
    outletId: string,
    deliveryEnabled: boolean,
  ) => {

    if (
      !mongoose.isValidObjectId(
        outletId
      )
    ) {
      throw new Error(
        "Invalid outlet ID"
      );
    }

    const outlet =
      await Outlet.findByIdAndUpdate(
        outletId,
        {
          $set: {
            deliveryEnabled,
          },
        },
        {
          new: true,
          runValidators: true,
        }
      );

    if (!outlet) {
      throw new Error(
        "Outlet not found"
      );
    }

    return outlet;
  };


// ============================================================
// UPDATE OUTLET STATUS
// ============================================================

export const setOutletStatus =
  async (
    outletId: string,
    active: boolean
  ) => {

    if (
      !mongoose.isValidObjectId(
        outletId
      )
    ) {
      throw new Error(
        "Invalid outlet ID"
      );
    }

    const outlet =
      await Outlet.findByIdAndUpdate(
        outletId,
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

    if (!outlet) {
      throw new Error(
        "Outlet not found"
      );
    }

    return outlet;
  };