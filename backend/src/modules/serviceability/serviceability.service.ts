

import { Types } from "mongoose";

import CustomerAddress from "../addresses/address.model.js";

import { Outlet } from "../outlets/outlet.model";

import { calculateCustomerEta, type CustomerEta } from "../eta/eta.service.js";

const DELIVERY_RADIUS_KM = Number(

  process.env.CUSTOMER_DELIVERY_RADIUS_KM,

);

// Canonical Quick Delivery browse fallback. This is the physical Motihari
// outlet that must be used whenever there is no usable customer location.
const MOTIHARI_BROWSE_OUTLET_ID = '6a8973b17c63b886ed400ccc';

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

  // Existing 0–2 km slab.
  // Below ₹99 -> ₹30; ₹99+ -> FREE.
  if (distanceKm <= 2) {
    return cartSubtotal >= 99 ? 0 : 30;
  }

  // Existing above 2–5 km slab.
  // Below ₹199 -> ₹40; ₹199+ -> FREE.
  if (distanceKm <= 7) {
    return cartSubtotal >= 199 ? 0 : 40;
  }

  // Existing above 5–7 km slab.
  // Below ₹499 -> ₹60; ₹499+ -> FREE.
  if (distanceKm == 7) {
    return cartSubtotal >= 499 ? 0 : 60;
  }

  // New above 7–10 km slab.
  // Below ₹300 -> ₹150; ₹300–below ₹600 -> ₹110; ₹600+ -> FREE.
  if (distanceKm <= 10) {
    if (cartSubtotal < 300) {
      return 150;
    }

    if (cartSubtotal < 600) {
      return 110;
    }

    return 0;
  }

  // Preserve the existing charge behavior beyond 10 km.
  // Serviceability is independently enforced by the configured radii.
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

  deliveryWindow?: {

    startTime: string;

    endTime: string;

  } | null;

  nextOpeningTime?: string | null;

  outlet: {

    id: string;

    code: string;

    name: string;

    address: string;

    latitude: number;

    longitude: number;

  } | null;

  /**

   * Outlet used only for outlet-scoped Home/Menu browsing.

   * This must not be used as delivery/order eligibility.

   */

  browseOutletId?: string | null;

  /**

   * Outlet used only for outlet-scoped Featured Collections.

   * Existing serviceability/outlet resolution remains unchanged.

   */

  featuredCollectionOutletId?: string | null;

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

const DELIVERY_SCHEDULE_DAYS: DeliveryScheduleDay[] = [

  "monday",

  "tuesday",

  "wednesday",

  "thursday",

  "friday",

  "saturday",

  "sunday",

];

const getNextDeliveryOpeningTime =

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

  }): string | null => {

    const schedule = outlet.deliverySchedule;

    if (!schedule) return null;

    const { day: currentDay, minutes: currentMinutes } =

      getCurrentIndiaDayAndMinutes();

    const currentDayIndex =

      DELIVERY_SCHEDULE_DAYS.indexOf(currentDay);

    if (currentDayIndex < 0) return null;

    for (

      let offset = 0;

      offset < DELIVERY_SCHEDULE_DAYS.length;

      offset += 1

    ) {

      const day =

        DELIVERY_SCHEDULE_DAYS[

          (currentDayIndex + offset) % DELIVERY_SCHEDULE_DAYS.length

        ];

      const slots = [...(schedule[day] ?? [])].sort(

        (a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime),

      );

      for (const slot of slots) {

        const start = timeToMinutes(slot.startTime);

        if (offset === 0 && start <= currentMinutes) {

          continue;

        }

        return slot.startTime;

      }

    }

    return null;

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

    // Schedule entries without a slot-specific range use the configured
    // CUSTOMER_DELIVERY_RADIUS_KM value.

    return (

      typeof activeSlot.deliveryRangeKm === "number" &&

      Number.isFinite(activeSlot.deliveryRangeKm) &&

      activeSlot.deliveryRangeKm > 0

        ? activeSlot.deliveryRangeKm

        : DELIVERY_RADIUS_KM

    );

  };

const getMainOutletForFeaturedCollections = <T extends {

  _id: unknown;

  code: string;

  name: string;

  location?: {

    address?: string;

    latitude?: number;

    longitude?: number;

  };

}>(

  outlets: T[],

) => {

  const configuredId = String(

    process.env.MAIN_OUTLET_ID ?? "",

  ).trim();

  if (

    configuredId &&

    Types.ObjectId.isValid(configuredId)

  ) {

    const configured = outlets.find(

      (outlet) =>

        String(outlet._id) === configuredId,

    );

    if (configured) {

      return configured;

    }

  }

  const configuredCode = String(

    process.env.MAIN_OUTLET_CODE ?? "",

  )

    .trim()

    .toUpperCase();

  if (configuredCode) {

    const configured = outlets.find(

      (outlet) =>

        outlet.code.toUpperCase() === configuredCode,

    );

    if (configured) {

      return configured;

    }

  }

  const chandmariMotihari = outlets.filter(

    (outlet) => {

      const haystack =

        `${outlet.name} ${outlet.location?.address ?? ""}`.toLowerCase();

      return (

        haystack.includes("chandmari") &&

        haystack.includes("motihari")

      );

    },

  );

  if (chandmariMotihari.length === 1) {

    return chandmariMotihari[0];

  }

  const chandmariOnly = outlets.filter(

    (outlet) => {

      const haystack =

        `${outlet.name} ${outlet.location?.address ?? ""}`.toLowerCase();

      return haystack.includes("chandmari");

    },

  );

  if (chandmariOnly.length === 1) {

    return chandmariOnly[0];

  }

  if (outlets.length === 1) {

    return outlets[0];

  }

  return null;

};

const resolveFeaturedCollectionOutletId = <T extends {

  _id: unknown;

  code: string;

  name: string;

  deliveryEnabled?: boolean;

  deliverySchedule?: Partial<Record<DeliveryScheduleDay, Array<{

    startTime: string;

    endTime: string;

    deliveryRangeKm?: number;

  }>>>;

  location?: { latitude?: number; longitude?: number; address?: string };

}>(

  outlets: T[],

  latitude: number,

  longitude: number,

) => {

  let bestServiceable: { outlet: T; distanceKm: number } | null = null;

  let nearest: { outlet: T; distanceKm: number } | null = null;

  for (const outlet of outlets) {

    const outletLatitude = outlet.location?.latitude;

    const outletLongitude = outlet.location?.longitude;

    if (typeof outletLatitude !== "number" || typeof outletLongitude !== "number") continue;

    const distanceKm = calculateDistanceKm(

      { latitude, longitude },

      { latitude: outletLatitude, longitude: outletLongitude },

    );

    if (!nearest || distanceKm < nearest.distanceKm) {

      nearest = { outlet, distanceKm };

    }

    if (outlet.deliveryEnabled === false) continue;

    const activeRange = getActiveDeliverySlotRangeKm(outlet);

    if (activeRange == null || distanceKm > activeRange) continue;

    if (!bestServiceable || distanceKm < bestServiceable.distanceKm) {

      bestServiceable = { outlet, distanceKm };

    }

  }

  if (bestServiceable) return String(bestServiceable.outlet._id);

  const mainOutlet = getMainOutletForFeaturedCollections(outlets);

  if (mainOutlet) return String(mainOutlet._id);

  return nearest ? String(nearest.outlet._id) : null;

};

/**
 * Resolves the outlet used only for Home/Menu browsing.
 *
 * Browse outlet selection is distance-only. It intentionally ignores delivery
 * enabled/schedule/closed state so Home/Menu continue to represent the closest
 * physical outlet independently from Quick Delivery availability.
 */
const resolveCustomerBrowseOutletId = <T extends {
  _id: unknown;
  location?: {
    latitude?: number;
    longitude?: number;
    address?: string;
  };
  code: string;
  name: string;
}>(
  outlets: T[],
  latitude: number,
  longitude: number,
): string | null => {
  let nearest: { outlet: T; distanceKm: number } | null = null;

  // Browse outlet selection is intentionally independent from delivery
  // availability. The closest physical Pizza With Yaar outlet supplies
  // Home/Menu context even when delivery is OFF, outside schedule, closed,
  // or otherwise unavailable.
  for (const outlet of outlets) {
    const outletLatitude = outlet.location?.latitude;
    const outletLongitude = outlet.location?.longitude;

    if (
      typeof outletLatitude !== "number" ||
      typeof outletLongitude !== "number"
    ) {
      continue;
    }

    const distanceKm = calculateDistanceKm(
      { latitude, longitude },
      { latitude: outletLatitude, longitude: outletLongitude },
    );

    if (!nearest || distanceKm < nearest.distanceKm) {
      nearest = { outlet, distanceKm };
    }
  }

  if (nearest) {
    return String(nearest.outlet._id);
  }

  return null;
};

/**
 * Resolve the browse fallback used when there is no usable customer
 * location. This is browse-only and must never be used to claim delivery
 * availability. Motihari is identified by its canonical outlet ID so the
 * fallback cannot drift with names, addresses, or operational flags.
 */
const resolveDefaultBrowseOutletId = <T extends {
  _id: unknown;
  code: string;
  name: string;
  location?: {
    address?: string;
    latitude?: number;
    longitude?: number;
  };
}>(outlets: T[]): string | null => {
  // The product requirement defines Motihari by its canonical database ID.
  // Do not infer the fallback from address/name/isMain because those can drift
  // independently of the actual physical outlet record.
  const motihari = outlets.find(
    (outlet) => String(outlet._id) === MOTIHARI_BROWSE_OUTLET_ID,
  );

  return motihari ? MOTIHARI_BROWSE_OUTLET_ID : null;
};

export const getDefaultCustomerBrowseOutlet = async () => {
  const outlet = await Outlet.findById(MOTIHARI_BROWSE_OUTLET_ID).lean();

  if (!outlet) {
    return null;
  }

  return {
    id: String(outlet._id),
    code: outlet.code,
    name: outlet.name,
    address: outlet.location?.address ?? "",
    latitude: outlet.location?.latitude ?? 0,
    longitude: outlet.location?.longitude ?? 0,
  };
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

    // Load all outlets once. Delivery/order eligibility continues to use the
    // operational subset, while browse selection uses every physical outlet.
    const allOutlets = await Outlet.find({}).lean();
    const outlets = allOutlets.filter((outlet) => outlet.active !== false);
    const browseOutlets = allOutlets;

    const browseOutletId =
      resolveCustomerBrowseOutletId(
        browseOutlets,
        latitude,
        longitude,
      ) ?? resolveDefaultBrowseOutletId(browseOutlets);

    if (!outlets.length) {

      return {

        available: false,

        availabilityReason: "NO_OUTLETS",

        distanceKm: null,

        deliveryCharge: null,

        outlet: null,

        browseOutletId,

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

        availabilityReason: "NO_OUTLETS",

        distanceKm: null,

        deliveryCharge: null,

        outlet: null,

        browseOutletId,

      };

    }

    const roundedDistance =

      Number(

        nearestDistanceKm.toFixed(

          2,

        ),

      );

    // The overall delivery coverage is controlled by the backend environment
    // value CUSTOMER_DELIVERY_RADIUS_KM. Do not hard-code its current value.
    // No outlet inside this configured coverage means the customer is not
    // serviceable at all, so the result is NO_OUTLETS.
    if (nearestDistanceKm > DELIVERY_RADIUS_KM) {

      return {

        available: false,

        availabilityReason: "OUT_OF_RANGE",

        distanceKm: roundedDistance,

        deliveryCharge: null,

        deliveryRangeKm: DELIVERY_RADIUS_KM,

        deliveryWindow: null,

        outlet: {
          id: nearestOutlet._id.toString(),
          code: nearestOutlet.code,
          name: nearestOutlet.name,
          address: nearestOutlet.location?.address ?? "",
          latitude: nearestOutlet.location?.latitude ?? 0,
          longitude: nearestOutlet.location?.longitude ?? 0,
        },

        browseOutletId,

        featuredCollectionOutletId:
          resolveFeaturedCollectionOutletId(
            outlets,
            latitude,
            longitude,
          ),

      };

    }

    const nearestOutletInfo = {

      id:

        nearestOutlet._id.toString(),

      code:

        nearestOutlet.code,

      name:

        nearestOutlet.name,

      address:

        nearestOutlet.location?.address ??

        "",

      latitude:

        nearestOutlet.location?.latitude ??

        0,

      longitude:

        nearestOutlet.location?.longitude ??

        0,

    };

    // Featured Collections resolve against ANY currently serviceable outlet.

    // Existing `serviceability.outlet` and its legacy nearest-outlet behaviour

    // remain untouched.

    const featuredCollectionOutletId =

      resolveFeaturedCollectionOutletId(outlets, latitude, longitude);
    // Delivery is available only during a configured

    // delivery slot for the current day.

    // No slot means delivery is unavailable.

    const activeSlotInfo =

      getActiveDeliverySlotInfo(

        nearestOutlet,

      );

    const activeSlotRangeKm =

      getActiveDeliverySlotRangeKm(

        nearestOutlet,

      );

    const { day: currentDay } =

      getCurrentIndiaDayAndMinutes();

    const currentDaySlots =

      nearestOutlet.deliverySchedule?.[currentDay] ?? [];

    if (

      activeSlotInfo === null ||

      activeSlotRangeKm === null

    ) {

      const nextOpeningTime =

        getNextDeliveryOpeningTime(nearestOutlet);

      return {

        available: false,

        availabilityReason:

          currentDaySlots.length === 0

            ? "NO_SCHEDULE_TODAY"

            : "OUTSIDE_SCHEDULE",

        distanceKm:

          roundedDistance,

        deliveryCharge: null,

        outlet: nearestOutletInfo,

        browseOutletId,

        featuredCollectionOutletId,

        nextOpeningTime,

      };

    }

    // The customer is already inside the configured overall radius.
    // The current active delivery slot may narrow that radius further.
    const available =

      roundedDistance <=

      activeSlotRangeKm;

    if (!available) {
      return {
        available: false,
        availabilityReason: "OUT_OF_RANGE",
        distanceKm: roundedDistance,
        deliveryCharge: null,
        deliveryRangeKm: activeSlotRangeKm,
        deliveryWindow: {
          startTime: activeSlotInfo.startTime,
          endTime: activeSlotInfo.endTime,
        },
        outlet: nearestOutletInfo,

        browseOutletId,
        featuredCollectionOutletId,
      };
    }

    // The customer is inside both the configured overall radius and the
    // active schedule range. A disabled delivery flag therefore represents
    // a temporary operational closure.
    if (nearestOutlet.deliveryEnabled === false) {
      return {
        available: false,
        availabilityReason: "DELIVERY_OFF",
        distanceKm: roundedDistance,
        deliveryCharge: null,
        deliveryRangeKm: activeSlotRangeKm,
        deliveryWindow: {
          startTime: activeSlotInfo.startTime,
          endTime: activeSlotInfo.endTime,
        },
        outlet: nearestOutletInfo,

        browseOutletId,
        featuredCollectionOutletId,
      };
    }

    const deliveryCharge =

      available &&

      cartSubtotal !== undefined

        ? getCustomerDeliveryCharge(

            roundedDistance,

            cartSubtotal,

          )

        : null;

    let eta: CustomerEta | null = null;

    if (available) {

      try {

        eta =

          await calculateCustomerEta({

            outletId:

              nearestOutlet._id.toString(),

            outletLatitude:

              nearestOutlet.location?.latitude ??

              0,

            outletLongitude:

              nearestOutlet.location?.longitude ??

              0,

            customerLatitude: latitude,

            customerLongitude: longitude,

            distanceKm: roundedDistance,

            status: "pre_order",

          });

      } catch (error) {

        // ETA is additive and must never break the existing

        // serviceability response.

        console.warn(

          "[ETA] Pre-order ETA calculation failed",

          error instanceof Error

            ? error.message

            : error,

        );

      }

    }

    return {

      available,

      availabilityReason:

        available

          ? "AVAILABLE"

          : "OUT_OF_RANGE",

      distanceKm:

        roundedDistance,

      deliveryCharge,

      deliveryRangeKm:

        activeSlotRangeKm,

      deliveryWindow: {

        startTime:

          activeSlotInfo.startTime,

        endTime:

          activeSlotInfo.endTime,

      },

      outlet: nearestOutletInfo,

      browseOutletId,

      featuredCollectionOutletId,

      ...(available ? { eta } : {}),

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

  nextOpeningTime: string | null;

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

    const outlets = await Outlet.find({ active: true }).lean();

    if (!outlets.length) {

      return {

        available: false,

        availabilityReason: "NO_OUTLETS",

        distanceKm: null,

        deliveryCharge: null,

        deliveryRangeKm: null,

        deliveryWindow: null,

        nextOpeningTime: null,

        outlet: null,

      };

    }

    let nearestOutlet:

      | (typeof outlets)[number]

      | null = null;

    let nearestDistanceKm = Number.POSITIVE_INFINITY;

    for (const outlet of outlets) {

      const outletLatitude = outlet.location?.latitude;

      const outletLongitude = outlet.location?.longitude;

      if (

        typeof outletLatitude !== "number" ||

        typeof outletLongitude !== "number"

      ) {

        continue;

      }

      const distanceKm = calculateDistanceKm(

        { latitude, longitude },

        { latitude: outletLatitude, longitude: outletLongitude },

      );

      if (distanceKm < nearestDistanceKm) {

        nearestDistanceKm = distanceKm;

        nearestOutlet = outlet;

      }

    }

    if (!nearestOutlet) {

      return {

        available: false,

        availabilityReason: "NO_OUTLETS",

        distanceKm: null,

        deliveryCharge: null,

        deliveryRangeKm: null,

        deliveryWindow: null,

        nextOpeningTime: null,

        outlet: null,

      };

    }

    const roundedDistance = Number(nearestDistanceKm.toFixed(2));

    const { day } = getCurrentIndiaDayAndMinutes();

    const currentDaySlots = nearestOutlet.deliverySchedule?.[day] ?? [];

    const activeSlotInfo = getActiveDeliverySlotInfo(nearestOutlet);

    const outlet = {

      id: nearestOutlet._id.toString(),

      code: nearestOutlet.code,

      name: nearestOutlet.name,

      address: nearestOutlet.location?.address ?? "",

      latitude: nearestOutlet.location?.latitude ?? 0,

      longitude: nearestOutlet.location?.longitude ?? 0,

    };

    const nextOpeningTime =

      getNextDeliveryOpeningTime(nearestOutlet);

    if (!currentDaySlots.length) {

      return {

        available: false,

        availabilityReason: "NO_SCHEDULE_TODAY",

        distanceKm: roundedDistance,

        deliveryCharge: null,

        deliveryRangeKm: null,

        deliveryWindow: null,

        nextOpeningTime,

        outlet,

      };

    }

    if (!activeSlotInfo) {

      return {

        available: false,

        availabilityReason: "OUTSIDE_SCHEDULE",

        distanceKm: roundedDistance,

        deliveryCharge: null,

        deliveryRangeKm: null,

        deliveryWindow: null,

        nextOpeningTime,

        outlet,

      };

    }

    return {

      available: true,

      availabilityReason: "AVAILABLE",

      distanceKm: roundedDistance,

      deliveryCharge: null,

      deliveryRangeKm: null,

      deliveryWindow: activeSlotInfo,

      nextOpeningTime: null,

      outlet,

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