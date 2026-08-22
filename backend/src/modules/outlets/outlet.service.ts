import mongoose from "mongoose";

import {
  Outlet,
} from "./outlet.model.js";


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
    location?: OutletLocationInput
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

    return await Outlet.create({
      code:
        normalizedCode,

      name:
        normalizedName,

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