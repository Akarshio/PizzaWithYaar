import { Order } from "../orders/order.model.js";
import { Outlet } from "../outlets/outlet.model.js";
import { getDrivingRouteEstimate } from "../location/googleMaps.service.js";

// ============================================================
// SIMPLE PHASE-1 ETA
//
// No rider app / rider GPS is required here.
// The travel leg is restaurant -> customer.
// ============================================================

const DEFAULT_PREP_MINUTES = 15;
const DEFAULT_PREP_MAX_MINUTES = 20;
const DEFAULT_BUFFER_MINUTES = 3;
const DEFAULT_LOAD_STEP_ORDERS = 3;
const DEFAULT_LOAD_STEP_MINUTES = 5;
const DEFAULT_MAX_LOAD_ADD_MINUTES = 10;
const DEFAULT_ROUTE_CACHE_TTL_MS = 60 * 1000;
const DEFAULT_PREP_CACHE_TTL_MS = 10 * 1000;

export type EtaStatus =
  | "pre_order"
  | "pending"
  | "confirmed"
  | "preparing"
  | "ready"
  | "delivery";

export interface CustomerEta {
  minMinutes: number;
  maxMinutes: number;
  status: EtaStatus;
  source: "road" | "fallback";
  /** Server-authoritative absolute ETA for countdown displays. */
  etaAt?: string | null;
}

export const buildOrderEtaTimestamp = (
  eta: Pick<CustomerEta, "minMinutes">,
  now = Date.now(),
): string | null => {
  // calculateCustomerEta returns the current remaining duration. Convert that
  // server-side duration into an absolute timestamp at the same calculation
  // time; the client only counts down to this server-provided value.
  if (!Number.isFinite(eta.minMinutes) || eta.minMinutes < 0) return null;
  const etaTimestamp = now + eta.minMinutes * 60000;
  return Number.isFinite(etaTimestamp)
    ? new Date(etaTimestamp).toISOString()
    : null;
};

type RouteCacheEntry = {
  expiresAt: number;
  durationMinutes: number;
};

type PrepCacheEntry = {
  expiresAt: number;
  activeKitchenOrders: number;
};

const routeCache = new Map<string, RouteCacheEntry>();
const prepCache = new Map<string, PrepCacheEntry>();

const readPositiveNumber = (
  value: string | undefined,
  fallback: number,
): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : fallback;
};

const getBasePrepRange = (): {
  minMinutes: number;
  maxMinutes: number;
} => {
  const minMinutes = Math.round(
    readPositiveNumber(
      process.env.ETA_BASE_PREP_MINUTES,
      DEFAULT_PREP_MINUTES,
    ),
  );

  const configuredMax = Math.round(
    readPositiveNumber(
      process.env.ETA_MAX_PREP_MINUTES,
      DEFAULT_PREP_MAX_MINUTES,
    ),
  );

  return {
    minMinutes,
    maxMinutes: Math.max(
      minMinutes,
      configuredMax,
    ),
  };
};

const getLoadAdjustmentMinutes = (
  activeKitchenOrders: number,
): number => {
  const stepOrders = Math.round(
    readPositiveNumber(
      process.env.ETA_LOAD_STEP_ORDERS,
      DEFAULT_LOAD_STEP_ORDERS,
    ),
  );

  const stepMinutes = Math.round(
    readPositiveNumber(
      process.env.ETA_LOAD_STEP_MINUTES,
      DEFAULT_LOAD_STEP_MINUTES,
    ),
  );

  const maxAddition = Math.round(
    readPositiveNumber(
      process.env.ETA_MAX_LOAD_ADD_MINUTES,
      DEFAULT_MAX_LOAD_ADD_MINUTES,
    ),
  );

  const addition =
    Math.floor(
      Math.max(0, activeKitchenOrders) /
        stepOrders,
    ) * stepMinutes;

  return Math.min(addition, maxAddition);
};

const routeKey = (
  originLatitude: number,
  originLongitude: number,
  destinationLatitude: number,
  destinationLongitude: number,
): string =>
  [
    originLatitude.toFixed(6),
    originLongitude.toFixed(6),
    destinationLatitude.toFixed(6),
    destinationLongitude.toFixed(6),
  ].join(":");

const roundUpMinutes = (value: number): number =>
  Math.max(1, Math.ceil(value));

const getRouteMinutes = async (
  originLatitude: number,
  originLongitude: number,
  destinationLatitude: number,
  destinationLongitude: number,
  fallbackDistanceKm?: number | null,
): Promise<{
  minMinutes: number;
  maxMinutes: number;
  source: "road" | "fallback";
}> => {
  const key = routeKey(
    originLatitude,
    originLongitude,
    destinationLatitude,
    destinationLongitude,
  );

  const now = Date.now();
  const cached = routeCache.get(key);

  if (cached && cached.expiresAt > now) {
    const minMinutes = cached.durationMinutes;
    const maxMinutes = Math.max(
      minMinutes,
      Math.ceil(minMinutes * 1.25),
    );

    return {
      minMinutes,
      maxMinutes,
      source: "road",
    };
  }

  try {
    const route =
      await getDrivingRouteEstimate(
        {
          latitude: originLatitude,
          longitude: originLongitude,
        },
        {
          latitude: destinationLatitude,
          longitude: destinationLongitude,
        },
      );

    const durationMinutes =
      roundUpMinutes(
        route.durationSeconds / 60,
      );

    routeCache.set(key, {
      expiresAt:
        now + DEFAULT_ROUTE_CACHE_TTL_MS,
      durationMinutes,
    });

    const maxMinutes = Math.max(
      durationMinutes,
      Math.ceil(durationMinutes * 1.25),
    );

    return {
      minMinutes: durationMinutes,
      maxMinutes,
      source: "road",
    };
  } catch (error) {
    // ETA must never break serviceability or order reads.
    // Use a deliberately rough fallback only when routing is
    // temporarily unavailable.
    console.warn(
      "[ETA] Route calculation failed; using fallback travel estimate",
      error instanceof Error
        ? error.message
        : error,
    );

    if (
      typeof fallbackDistanceKm === "number" &&
      Number.isFinite(fallbackDistanceKm) &&
      fallbackDistanceKm >= 0
    ) {
      // Conservative fallback: ~20 km/h. This is not presented as
      // a road distance; it is only an availability fallback.
      const fallbackMin =
        roundUpMinutes(
          fallbackDistanceKm * 3,
        );

      return {
        minMinutes: fallbackMin,
        maxMinutes: Math.max(
          fallbackMin,
          Math.ceil(fallbackMin * 1.25),
        ),
        source: "fallback",
      };
    }

    return {
      minMinutes: 0,
      maxMinutes: 0,
      source: "fallback",
    };
  }
};

const getActiveKitchenOrderCount = async (
  outletId: string,
): Promise<number> => {
  const now = Date.now();
  const cached = prepCache.get(outletId);

  if (cached && cached.expiresAt > now) {
    return cached.activeKitchenOrders;
  }

  const activeKitchenOrders =
    await Order.countDocuments({
      outletId,
      orderStatus: {
        $in: ["confirmed", "preparing"],
      },
    });

  prepCache.set(outletId, {
    expiresAt:
      now + DEFAULT_PREP_CACHE_TTL_MS,
    activeKitchenOrders,
  });

  return activeKitchenOrders;
};

const getPreparationRange = (
  activeKitchenOrders: number,
): {
  minMinutes: number;
  maxMinutes: number;
} => {
  const base = getBasePrepRange();
  const loadAddition =
    getLoadAdjustmentMinutes(
      activeKitchenOrders,
    );

  return {
    minMinutes:
      base.minMinutes + loadAddition,
    maxMinutes:
      base.maxMinutes + loadAddition,
  };
};

export const calculateCustomerEta =
  async ({
    outletId,
    outletLatitude,
    outletLongitude,
    customerLatitude,
    customerLongitude,
    distanceKm,
    status,
    acceptedAt,
  }: {
    outletId: string;
    outletLatitude: number;
    outletLongitude: number;
    customerLatitude: number;
    customerLongitude: number;
    distanceKm?: number | null;
    status: EtaStatus;
    acceptedAt?: Date | string | null;
  }): Promise<CustomerEta | null> => {
    if (status === "ready" || status === "delivery") {
      const travel = await getRouteMinutes(
        outletLatitude,
        outletLongitude,
        customerLatitude,
        customerLongitude,
        distanceKm,
      );

      const bufferMinutes = Math.round(
        readPositiveNumber(
          process.env.ETA_BUFFER_MINUTES,
          DEFAULT_BUFFER_MINUTES,
        ),
      );

      return {
        minMinutes:
          travel.minMinutes + bufferMinutes,
        maxMinutes:
          travel.maxMinutes + bufferMinutes,
        status,
        source: travel.source,
      };
    }

    const activeKitchenOrders =
      await getActiveKitchenOrderCount(
        outletId,
      );

    let preparation =
      getPreparationRange(
        activeKitchenOrders,
      );

    if (status === "preparing") {
      const acceptedTime =
        acceptedAt instanceof Date
          ? acceptedAt.getTime()
          : acceptedAt
            ? new Date(acceptedAt).getTime()
            : NaN;

      const elapsedMinutes =
        Number.isFinite(acceptedTime)
          ? Math.max(
              0,
              Math.floor(
                (Date.now() - acceptedTime) /
                  60000,
              ),
            )
          : 0;

      preparation = {
        minMinutes: Math.max(
          5,
          preparation.minMinutes -
            elapsedMinutes,
        ),
        maxMinutes: Math.max(
          5,
          preparation.maxMinutes -
            elapsedMinutes,
        ),
      };
    }

    const travel = await getRouteMinutes(
      outletLatitude,
      outletLongitude,
      customerLatitude,
      customerLongitude,
      distanceKm,
    );

    const bufferMinutes = Math.round(
      readPositiveNumber(
        process.env.ETA_BUFFER_MINUTES,
        DEFAULT_BUFFER_MINUTES,
      ),
    );

    return {
      minMinutes:
        preparation.minMinutes +
        travel.minMinutes +
        bufferMinutes,
      maxMinutes:
        preparation.maxMinutes +
        travel.maxMinutes +
        bufferMinutes,
      status,
      source: travel.source,
    };
  };

export const calculateEtaForOrder =
  async (order: {
    outletId: unknown;
    orderStatus: string;
    createdAt?: Date | string | null;
    updatedAt?: Date | string | null;
    acceptedAt?: Date | string | null;
    deliveryAddress?: {
      latitude: number;
      longitude: number;
    };
  }): Promise<CustomerEta | null> => {
    if (
      order.orderStatus === "cancelled" ||
      order.orderStatus === "completed" ||
      !order.deliveryAddress
    ) {
      return null;
    }

    const outletId =
      String(order.outletId ?? "").trim();

    if (!outletId) {
      return null;
    }

    const outlet =
      await Outlet.findById(
        outletId,
      ).lean();

    if (
      !outlet ||
      typeof outlet.location?.latitude !==
        "number" ||
      typeof outlet.location?.longitude !==
        "number"
    ) {
      return null;
    }

    const eta = await calculateCustomerEta({
      outletId,
      outletLatitude:
        outlet.location.latitude,
      outletLongitude:
        outlet.location.longitude,
      customerLatitude:
        order.deliveryAddress.latitude,
      customerLongitude:
        order.deliveryAddress.longitude,
      status:
        order.orderStatus as EtaStatus,
      acceptedAt: order.acceptedAt,
    });

    if (!eta) return null;

    return {
      ...eta,
      etaAt: buildOrderEtaTimestamp(eta),
    };
  };
