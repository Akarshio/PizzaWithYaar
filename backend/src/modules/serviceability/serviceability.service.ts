import { Outlet } from "../outlets/outlet.model";
import { Types } from "mongoose";
import CustomerAddress from "../addresses/address.model.js";

const DELIVERY_RADIUS_KM = Number(
  process.env.CUSTOMER_DELIVERY_RADIUS_KM ?? "7",
);

// Customer delivery charges are based on the pre-discount cart subtotal.
export const getCustomerDeliveryCharge = (
  distanceKm: number | null | undefined,
  cartSubtotal: number,
): number => {
  if (
    distanceKm == null ||
    !Number.isFinite(distanceKm)
  ) {
    return 0;
  }

  if (
    !Number.isFinite(cartSubtotal) ||
    cartSubtotal < 0
  ) {
    throw new Error("Invalid cart subtotal");
  }

  // 0–2 km
  // Below ₹99  -> ₹20
  // ₹99+       -> FREE
  if (distanceKm <= 2) {
    return cartSubtotal >= 99 ? 0 : 20;
  }

  // 2–5 km
  // Below ₹199 -> ₹20
  // ₹199+      -> FREE
  if (distanceKm <= 5) {
    return cartSubtotal >= 199 ? 0 : 20;
  }

  // 5–7 km
  // Below ₹499 -> ₹30
  // ₹499+      -> FREE
  if (distanceKm <= 7) {
    return cartSubtotal >= 499 ? 0 : 30;
  }

  // Existing out-of-range handling remains unchanged.
  return 0;
};

if (
  !Number.isFinite(DELIVERY_RADIUS_KM) ||
  DELIVERY_RADIUS_KM <= 0
) {
  throw new Error(
    "CUSTOMER_DELIVERY_RADIUS_KM must be a positive number",
  );
}

export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface ServiceabilityResult {
  available: boolean;
  distanceKm: number | null;
  deliveryCharge: number | null;
  outlet: {
    id: string;
    code: string;
    name: string;
    address: string;
    latitude: number;
    longitude: number;
  } | null;
}

const validateCoordinates = (
  latitude: number,
  longitude: number,
): void => {
  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    throw new Error(
      "Invalid latitude",
    );
  }

  if (
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error(
      "Invalid longitude",
    );
  }
};

const toRadians = (
  degrees: number,
): number =>
  (degrees * Math.PI) / 180;

const calculateDistanceKm = (
  from: Coordinates,
  to: Coordinates,
): number => {
  const earthRadiusKm = 6371;

  const latitudeDifference =
    toRadians(
      to.latitude -
        from.latitude,
    );

  const longitudeDifference =
    toRadians(
      to.longitude -
        from.longitude,
    );

  const fromLatitude =
    toRadians(
      from.latitude,
    );

  const toLatitude =
    toRadians(
      to.latitude,
    );

  const a =
    Math.sin(
      latitudeDifference / 2,
    ) **
      2 +
    Math.cos(
      fromLatitude,
    ) *
      Math.cos(
        toLatitude,
      ) *
      Math.sin(
        longitudeDifference / 2,
      ) **
        2;

  const c =
    2 *
    Math.atan2(
      Math.sqrt(a),
      Math.sqrt(1 - a),
    );

  return earthRadiusKm * c;
};

export const checkCustomerServiceability =
  async (
    latitude: number,
    longitude: number,
    cartSubtotal?: number,
  ): Promise<ServiceabilityResult> => {
    validateCoordinates(
      latitude,
      longitude,
    );

    if (
      cartSubtotal !== undefined &&
      (
        !Number.isFinite(cartSubtotal) ||
        cartSubtotal < 0
      )
    ) {
      throw new Error(
        "Invalid cart subtotal",
      );
    }

    const outlets =
      await Outlet.find({
        active: true,
      }).lean();

    if (!outlets.length) {
      return {
        available: false,
        distanceKm: null,
        deliveryCharge: null,
        outlet: null,
      };
    }

    let nearestOutlet:
      | (typeof outlets)[number]
      | null = null;

    let nearestDistanceKm =
      Number.POSITIVE_INFINITY;

    for (const outlet of outlets) {
      const outletLatitude =
        outlet.location?.latitude;

      const outletLongitude =
        outlet.location?.longitude;

      if (
        typeof outletLatitude !==
          "number" ||
        typeof outletLongitude !==
          "number"
      ) {
        continue;
      }

      const distanceKm =
        calculateDistanceKm(
          {
            latitude,
            longitude,
          },
          {
            latitude:
              outletLatitude,
            longitude:
              outletLongitude,
          },
        );

      if (
        distanceKm <
        nearestDistanceKm
      ) {
        nearestDistanceKm =
          distanceKm;

        nearestOutlet =
          outlet;
      }
    }

    if (!nearestOutlet) {
      return {
        available: false,
        distanceKm: null,
        deliveryCharge: null,
        outlet: null,
      };
    }

    const roundedDistance =
      Number(
        nearestDistanceKm.toFixed(
          2,
        ),
      );

    // Existing serviceability rule remains unchanged:
    // customer must be within the configured delivery radius.
    const available =
      roundedDistance <=
      DELIVERY_RADIUS_KM;

    const deliveryCharge =
      available &&
      cartSubtotal !== undefined
        ? getCustomerDeliveryCharge(
            roundedDistance,
            cartSubtotal,
          )
        : null;

    return {
      available,
      distanceKm:
        roundedDistance,

      deliveryCharge,

      outlet: available
        ? {
            id:
              nearestOutlet._id.toString(),

            code:
              nearestOutlet.code,

            name:
              nearestOutlet.name,

            address:
              nearestOutlet.location
                ?.address ?? "",

            latitude:
              nearestOutlet.location
                ?.latitude ??
              0,

            longitude:
              nearestOutlet.location
                ?.longitude ??
              0,
          }
        : null,
    };
  };

export const getDeliveryRadiusKm =
  (): number =>
    DELIVERY_RADIUS_KM;

export const checkCustomerAddressServiceability =
  async (
    customerId: string,
    addressId: string,
    cartSubtotal?: number,
  ): Promise<ServiceabilityResult> => {
    if (
      !Types.ObjectId.isValid(
        customerId,
      )
    ) {
      throw new Error(
        "Invalid customer ID",
      );
    }

    if (
      !Types.ObjectId.isValid(
        addressId,
      )
    ) {
      throw new Error(
        "Invalid address ID",
      );
    }

    if (
      cartSubtotal !== undefined &&
      (
        !Number.isFinite(cartSubtotal) ||
        cartSubtotal < 0
      )
    ) {
      throw new Error(
        "Invalid cart subtotal",
      );
    }

    const address =
      await CustomerAddress.findOne({
        _id: addressId,
        customerId,
      });

    if (!address) {
      throw new Error(
        "Address not found",
      );
    }

    return checkCustomerServiceability(
      address.latitude,
      address.longitude,
      cartSubtotal,
    );
  };