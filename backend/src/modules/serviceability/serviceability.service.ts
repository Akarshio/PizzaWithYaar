
import { Types } from "mongoose";
import CustomerAddress from "../addresses/address.model.js";
import { Outlet } from "../outlets/outlet.model";
import { calculateCustomerEta, type CustomerEta } from "../eta/eta.service.js";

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


const validateCoordinates = (
  latitude: number,
  longitude: number,
): void => {
  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    throw new Error("Invalid latitude");
  }

  if (
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error("Invalid longitude");
  }
};

const toRadians = (degrees: number): number =>
  (degrees * Math.PI) / 180;

const calculateDistanceKm = (
  from: Coordinates,
  to: Coordinates,
): number => {
  const earthRadiusKm = 6371;

  const latitudeDifference = toRadians(
    to.latitude - from.latitude,
  );
  const longitudeDifference = toRadians(
    to.longitude - from.longitude,
  );
  const fromLatitude = toRadians(from.latitude);
  const toLatitude = toRadians(to.latitude);

  const a =
    Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(fromLatitude) *
      Math.cos(toLatitude) *
      Math.sin(longitudeDifference / 2) ** 2;

  const c =
    2 *
    Math.atan2(
      Math.sqrt(a),
      Math.sqrt(1 - a),
    );

  return earthRadiusKm * c;
};

export interface ServiceabilityResult {
  available: boolean;
  availabilityReason:
    | "AVAILABLE"
    | "OUT_OF_RANGE"
    | "DELIVERY_OFF"
    | "NO_SCHEDULE_TODAY"
    | "OUTSIDE_SCHEDULE"
    | "NO_OUTLETS";
  distanceKm: number | null;
  deliveryCharge: number | null;
  deliveryRangeKm?: number | null;
  outletResolution?: "SERVICEABLE" | "MAIN_FALLBACK";
  deliveryWindow?: {
    startTime: string;
    endTime: string;
  } | null;
  outlet: {
    id: string;
    code: string;
    name: string;
    address: string;
    latitude: number;
    longitude: number;
  } | null;
  eta?: CustomerEta | null;
}

type DeliveryScheduleDay =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

const timeToMinutes = (time: string): number => {
  const [hours, minutes] =
    time.split(":").map(Number);

  return hours * 60 + minutes;
};

const getCurrentIndiaDayAndMinutes =
  (): {
    day: DeliveryScheduleDay;
    minutes: number;
  } => {
    const parts =
      new Intl.DateTimeFormat(
        "en-IN",
        {
          timeZone: "Asia/Kolkata",
          weekday: "long",
          hour: "2-digit",
          minute: "2-digit",
          hourCycle: "h23",
        },
      ).formatToParts(
        new Date(),
      );

    const values =
      Object.fromEntries(
        parts
          .filter(
            (part) =>
              part.type !== "literal",
          )
          .map((part) => [
            part.type,
            part.value,
          ]),
      );

    return {
      day:
        values.weekday.toLowerCase() as DeliveryScheduleDay,
      minutes:
        Number(values.hour) * 60 +
        Number(values.minute),
    };
  };

type ActiveDeliverySlotInfo = {
  startTime: string;
  endTime: string;
};

const getActiveDeliverySlotInfo =
  (outlet: {
    deliverySchedule?: Partial<
      Record<
        DeliveryScheduleDay,
        Array<{
          startTime: string;
          endTime: string;
          deliveryRangeKm?: number;
        }>
      >
    >;
  }): ActiveDeliverySlotInfo | null => {
    const schedule = outlet.deliverySchedule;

    if (!schedule) {
      return null;
    }

    const { day, minutes } =
      getCurrentIndiaDayAndMinutes();

    const slots = schedule[day] ?? [];

    const activeSlot = slots.find((slot) => {
      const start = timeToMinutes(slot.startTime);
      const end = timeToMinutes(slot.endTime);
      return minutes >= start && minutes < end;
    });

    if (!activeSlot) {
      return null;
    }

    return {
      startTime: activeSlot.startTime,
      endTime: activeSlot.endTime,
    };
  };

const getActiveDeliverySlotRangeKm =
  (outlet: {
    deliverySchedule?: Partial<
      Record<
        DeliveryScheduleDay,
        Array<{
          startTime: string;
          endTime: string;
          deliveryRangeKm?: number;
        }>
      >
    >;
  }): number | null => {
    const schedule = outlet.deliverySchedule;

    if (!schedule) {
      return null;
    }

    const { day, minutes } =
      getCurrentIndiaDayAndMinutes();

    const slots = schedule[day] ?? [];

    const activeSlot = slots.find((slot) => {
      const start = timeToMinutes(slot.startTime);
      const end = timeToMinutes(slot.endTime);
      return minutes >= start && minutes < end;
    });

    if (!activeSlot) {
      return null;
    }

    // Existing schedule entries without a slot-specific range keep the
    // legacy global 7 km delivery radius.
    return (
      typeof activeSlot.deliveryRangeKm === "number" &&
      Number.isFinite(activeSlot.deliveryRangeKm) &&
      activeSlot.deliveryRangeKm > 0
        ? activeSlot.deliveryRangeKm
        : DELIVERY_RADIUS_KM
    );
  };

const getMaxConfiguredDeliveryRangeKm = (outlet: {
  deliverySchedule?: Partial<Record<DeliveryScheduleDay, Array<{ deliveryRangeKm?: number }>>>;
}): number => {
  const configuredRanges: number[] = [];
  const schedule = outlet.deliverySchedule;

  if (schedule) {
    for (const day of Object.values(schedule)) {
      for (const slot of day ?? []) {
        if (
          typeof slot.deliveryRangeKm === "number" &&
          Number.isFinite(slot.deliveryRangeKm) &&
          slot.deliveryRangeKm > 0
        ) {
          configuredRanges.push(slot.deliveryRangeKm);
        }
      }
    }
  }

  return configuredRanges.length
    ? Math.max(...configuredRanges)
    : DELIVERY_RADIUS_KM;
};

const buildOutletInfo = (outlet: {
  _id: unknown;
  code: string;
  name: string;
  location?: { address?: string; latitude?: number; longitude?: number };
}) => ({
  id: String(outlet._id),
  code: outlet.code,
  name: outlet.name,
  address: outlet.location?.address ?? "",
  latitude: outlet.location?.latitude ?? 0,
  longitude: outlet.location?.longitude ?? 0,
});

type MainOutletCandidate = {
  _id: unknown;
  code: string;
  name: string;
  active: boolean;
  isMain?: boolean;
  deliveryEnabled: boolean;
  deliverySchedule?: Partial<
    Record<
      DeliveryScheduleDay,
      Array<{
        startTime: string;
        endTime: string;
        deliveryRangeKm?: number;
      }>
    >
  >;
  location?: {
    address?: string;
    latitude?: number;
    longitude?: number;
  };
};

const getMainOutlet = <T extends MainOutletCandidate>(
  activeOutlets: T[],
): T | null => {
  const configuredId = String(process.env.MAIN_OUTLET_ID ?? "").trim();
  if (configuredId && Types.ObjectId.isValid(configuredId)) {
    const configured = activeOutlets.find(
      (outlet) => String(outlet._id) === configuredId,
    );
    if (configured) return configured;
  }

  const configuredCode = String(process.env.MAIN_OUTLET_CODE ?? "").trim().toUpperCase();
  if (configuredCode) {
    const configured = activeOutlets.find(
      (outlet) => outlet.code.toUpperCase() === configuredCode,
    );
    if (configured) return configured;
  }

  const marked = activeOutlets.filter((outlet) => outlet.isMain === true);
  if (marked.length === 1) return marked[0];
  if (marked.length > 1) {
    return [...marked].sort((a, b) => a.code.localeCompare(b.code))[0];
  }

  // Legacy-safe automatic recognition for the existing Chandmari, Motihari
  // business outlet. Explicit env/database configuration always wins.
  const chandmariMotihari = activeOutlets.filter((outlet) => {
    const haystack = `${outlet.name} ${outlet.location?.address ?? ""}`.toLowerCase();
    return haystack.includes("chandmari") && haystack.includes("motihari");
  });
  if (chandmariMotihari.length === 1) return chandmariMotihari[0];

  // If the existing legacy outlet record identifies the business location
  // only as Chandmari (without Motihari in the stored address), use it when
  // it is uniquely identifiable. This is still only a fallback; explicit
  // environment/database configuration takes precedence.
  const chandmariOnly = activeOutlets.filter((outlet) => {
    const haystack = `${outlet.name} ${outlet.location?.address ?? ""}`.toLowerCase();
    return haystack.includes("chandmari");
  });
  if (chandmariOnly.length === 1) return chandmariOnly[0];

  // Single-outlet deployments have no ambiguity and preserve legacy behavior.
  if (activeOutlets.length === 1) return activeOutlets[0];

  return null;
};

export const checkCustomerServiceability =
  async (
    latitude: number,
    longitude: number,
    cartSubtotal?: number,
  ): Promise<ServiceabilityResult & { outletResolution?: "SERVICEABLE" | "MAIN_FALLBACK" }> => {
    validateCoordinates(latitude, longitude);

    if (
      cartSubtotal !== undefined &&
      (!Number.isFinite(cartSubtotal) || cartSubtotal < 0)
    ) {
      throw new Error("Invalid cart subtotal");
    }

    const outlets = await Outlet.find({ active: true }).lean();

    if (!outlets.length) {
      return {
        available: false,
        availabilityReason: "NO_OUTLETS",
        distanceKm: null,
        deliveryCharge: null,
        outlet: null,
      };
    }

    const evaluated = outlets
      .filter(
        (outlet) =>
          typeof outlet.location?.latitude === "number" &&
          typeof outlet.location?.longitude === "number",
      )
      .map((outlet) => {
        const distanceKm = calculateDistanceKm(
          { latitude, longitude },
          {
            latitude: outlet.location!.latitude as number,
            longitude: outlet.location!.longitude as number,
          },
        );
        const activeSlotInfo = getActiveDeliverySlotInfo(outlet);
        const activeSlotRangeKm = getActiveDeliverySlotRangeKm(outlet);
        const contextRangeKm = activeSlotRangeKm ?? getMaxConfiguredDeliveryRangeKm(outlet);
        const withinContextRange = distanceKm <= contextRangeKm;
        const availableNow =
          outlet.deliveryEnabled !== false &&
          activeSlotInfo !== null &&
          activeSlotRangeKm !== null &&
          distanceKm <= activeSlotRangeKm;

        return {
          outlet,
          distanceKm,
          activeSlotInfo,
          activeSlotRangeKm,
          withinContextRange,
          availableNow,
        };
      });

    const inRange = evaluated.filter((candidate) => candidate.withinContextRange);
    const selected = [...inRange]
      .sort((a, b) => {
        if (a.availableNow !== b.availableNow) {
          return a.availableNow ? -1 : 1;
        }
        return a.distanceKm - b.distanceKm;
      })[0];

    let candidate = selected;
    let outletResolution: "SERVICEABLE" | "MAIN_FALLBACK" = "SERVICEABLE";

    if (!candidate) {
      const mainOutlet = getMainOutlet(outlets);
      if (mainOutlet && mainOutlet.location?.latitude != null && mainOutlet.location?.longitude != null) {
        const distanceKm = calculateDistanceKm(
          { latitude, longitude },
          {
            latitude: mainOutlet.location.latitude,
            longitude: mainOutlet.location.longitude,
          },
        );
        candidate = {
          outlet: mainOutlet,
          distanceKm,
          activeSlotInfo: getActiveDeliverySlotInfo(mainOutlet),
          activeSlotRangeKm: getActiveDeliverySlotRangeKm(mainOutlet),
          withinContextRange: false,
          availableNow: false,
        };
        outletResolution = "MAIN_FALLBACK";
      }
    }

    if (!candidate) {
      return {
        available: false,
        availabilityReason: "NO_OUTLETS",
        distanceKm: null,
        deliveryCharge: null,
        outlet: null,
      };
    }

    const roundedDistance = Number(candidate.distanceKm.toFixed(2));
    const currentDay = getCurrentIndiaDayAndMinutes().day;
    const currentDaySlots = candidate.outlet.deliverySchedule?.[currentDay] ?? [];

    if (candidate.outlet.deliveryEnabled === false) {
      return {
        available: false,
        availabilityReason: "DELIVERY_OFF",
        distanceKm: roundedDistance,
        deliveryCharge: null,
        deliveryRangeKm: candidate.activeSlotRangeKm ?? getMaxConfiguredDeliveryRangeKm(candidate.outlet),
        deliveryWindow: candidate.activeSlotInfo,
        outlet: buildOutletInfo(candidate.outlet),
        outletResolution,
      };
    }

    if (!candidate.activeSlotInfo || candidate.activeSlotRangeKm === null) {
      return {
        available: false,
        availabilityReason: currentDaySlots.length === 0 ? "NO_SCHEDULE_TODAY" : "OUTSIDE_SCHEDULE",
        distanceKm: roundedDistance,
        deliveryCharge: null,
        deliveryRangeKm: candidate.activeSlotRangeKm ?? getMaxConfiguredDeliveryRangeKm(candidate.outlet),
        deliveryWindow: null,
        outlet: buildOutletInfo(candidate.outlet),
        outletResolution,
      };
    }

    const available = candidate.withinContextRange && candidate.distanceKm <= candidate.activeSlotRangeKm;
    const deliveryCharge =
      available && cartSubtotal !== undefined
        ? getCustomerDeliveryCharge(candidate.distanceKm, cartSubtotal)
        : null;

    let eta: CustomerEta | null = null;
    if (available) {
      try {
        eta = await calculateCustomerEta({
          outletId: String(candidate.outlet._id),
          outletLatitude: candidate.outlet.location?.latitude ?? 0,
          outletLongitude: candidate.outlet.location?.longitude ?? 0,
          customerLatitude: latitude,
          customerLongitude: longitude,
          distanceKm: roundedDistance,
          status: "pre_order",
        });
      } catch (error) {
        console.warn("[ETA] Pre-order ETA calculation failed", error instanceof Error ? error.message : error);
      }
    }

    return {
      available,
      availabilityReason: available ? "AVAILABLE" : "OUT_OF_RANGE",
      distanceKm: roundedDistance,
      deliveryCharge,
      deliveryRangeKm: candidate.activeSlotRangeKm,
      deliveryWindow: candidate.activeSlotInfo,
      outlet: buildOutletInfo(candidate.outlet),
      ...(available ? { eta } : {}),
      outletResolution,
    };
  };

export interface TakeawayAvailabilityResult {
  available: boolean;
  availabilityReason:
    | "AVAILABLE"
    | "NO_SCHEDULE_TODAY"
    | "OUTSIDE_SCHEDULE"
    | "NO_OUTLETS";
  distanceKm: number | null;
  deliveryCharge: null;
  deliveryRangeKm: null;
  deliveryWindow: {
    startTime: string;
    endTime: string;
  } | null;
  outlet: {
    id: string;
    code: string;
    name: string;
    address: string;
    latitude: number;
    longitude: number;
  } | null;
}

/**
 * Take Away uses the customer's current coordinates to resolve the nearest
 * active outlet, then uses the same existing outlet day/time schedule as the
 * delivery flow. DeliveryEnabled and delivery range are intentionally not
 * consulted here.
 */
export const checkCustomerTakeawayAvailability =
  async (
    latitude: number,
    longitude: number,
  ): Promise<TakeawayAvailabilityResult> => {
    validateCoordinates(latitude, longitude);

    const options = await getCustomerTakeawayOutlets(latitude, longitude);
    if (!options.length) {
      return {
        available: false,
        availabilityReason: "NO_OUTLETS",
        distanceKm: null,
        deliveryCharge: null,
        deliveryRangeKm: null,
        deliveryWindow: null,
        outlet: null,
      };
    }

    // Prefer the nearest outlet that is actually open for pickup. If none is
    // open right now, keep the nearest outlet as the informative fallback so
    // the customer can still see the closest branch and change it manually.
    const selected = options.find((item) => item.available) ?? options[0];

    return {
      available: selected.available,
      availabilityReason: selected.availabilityReason,
      distanceKm: selected.distanceKm,
      deliveryCharge: null,
      deliveryRangeKm: null,
      deliveryWindow: selected.deliveryWindow,
      outlet: {
        id: selected.id,
        code: selected.code,
        name: selected.name,
        address: selected.address,
        latitude: selected.latitude,
        longitude: selected.longitude,
      },
    };
  };

export interface TakeawayOutletOption {
  id: string;
  code: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  distanceKm: number;
  available: boolean;
  availabilityReason:
    | "AVAILABLE"
    | "NO_SCHEDULE_TODAY"
    | "OUTSIDE_SCHEDULE";
  deliveryWindow: {
    startTime: string;
    endTime: string;
  } | null;
}

export const getCustomerTakeawayOutlets =
  async (
    latitude: number,
    longitude: number,
  ): Promise<TakeawayOutletOption[]> => {
    validateCoordinates(latitude, longitude);

    const outlets = await Outlet.find({ active: true }).lean();

    return outlets
      .filter((outlet) =>
        typeof outlet.location?.latitude === "number" &&
        typeof outlet.location?.longitude === "number",
      )
      .map((outlet) => {
        const distanceKm = Number(
          calculateDistanceKm(
            { latitude, longitude },
            {
              latitude: outlet.location?.latitude as number,
              longitude: outlet.location?.longitude as number,
            },
          ).toFixed(2),
        );

        const { day } = getCurrentIndiaDayAndMinutes();
        const currentDaySlots = outlet.deliverySchedule?.[day] ?? [];
        const activeSlotInfo = getActiveDeliverySlotInfo(outlet);

        const availabilityReason:
          TakeawayOutletOption["availabilityReason"] =
          currentDaySlots.length === 0
            ? "NO_SCHEDULE_TODAY"
            : activeSlotInfo
              ? "AVAILABLE"
              : "OUTSIDE_SCHEDULE";

        return {
          id: outlet._id.toString(),
          code: outlet.code,
          name: outlet.name,
          address: outlet.location?.address ?? "",
          latitude: outlet.location?.latitude as number,
          longitude: outlet.location?.longitude as number,
          distanceKm,
          available: availabilityReason === "AVAILABLE",
          availabilityReason,
          deliveryWindow: activeSlotInfo,
        };
      })
      .sort((a, b) => a.distanceKm - b.distanceKm);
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