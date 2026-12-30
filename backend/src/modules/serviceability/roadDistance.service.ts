import { getDrivingRouteDistance } from "../location/googleMaps.service.js";
import type { Coordinates } from "../location/location.types.js";

export const ROAD_DISTANCE_MAX_CONCURRENCY = 3;

// This limit is process-wide, not just per customer lookup, so concurrent
// serviceability checks cannot each fan out three additional provider calls.
let activeRoadDistanceRequests = 0;
const roadDistanceRequestWaiters: Array<() => void> = [];

const withBoundedRoadDistanceConcurrency = async <T>(
  operation: () => Promise<T>,
): Promise<T> => {
  if (activeRoadDistanceRequests >= ROAD_DISTANCE_MAX_CONCURRENCY) {
    await new Promise<void>((resolve) => {
      roadDistanceRequestWaiters.push(resolve);
    });
  } else {
    activeRoadDistanceRequests += 1;
  }

  try {
    return await operation();
  } finally {
    const next = roadDistanceRequestWaiters.shift();
    if (next) {
      // Hand the released slot directly to the next waiting operation.
      next();
    } else {
      activeRoadDistanceRequests -= 1;
    }
  }
};

export interface OutletWithCoordinates {
  _id: unknown;
  location?: {
    latitude?: number;
    longitude?: number;
  };
}

export interface OutletRoadDistance<T extends OutletWithCoordinates> {
  outlet: T;
  distanceKm: number;
}

export type RoadDistanceResolver = (
  origin: Coordinates,
  destination: Coordinates,
) => Promise<number | null>;

const hasValidCoordinates = (
  latitude: unknown,
  longitude: unknown,
): latitude is number =>
  typeof latitude === "number" &&
  Number.isFinite(latitude) &&
  latitude >= -90 &&
  latitude <= 90 &&
  typeof longitude === "number" &&
  Number.isFinite(longitude) &&
  longitude >= -180 &&
  longitude <= 180;

/**
 * Calculates authoritative Google driving road distances for outlets with valid
 * coordinates. Requests are bounded to avoid a burst of Google Routes calls.
 * A confirmed no-route result is omitted; provider failures reject the whole
 * operation so callers cannot select an outlet from incomplete route data.
 */
type RoadDistanceDirection = "OUTLET_TO_CUSTOMER" | "CUSTOMER_TO_OUTLET";

const resolveOutletRoadDistances = async <
  T extends OutletWithCoordinates,
>(
  outlets: T[],
  customer: Coordinates,
  direction: RoadDistanceDirection,
  resolveDistance: RoadDistanceResolver = getDrivingRouteDistance,
): Promise<OutletRoadDistance<T>[]> => {
  const candidates = outlets.filter((outlet) =>
    hasValidCoordinates(
      outlet.location?.latitude,
      outlet.location?.longitude,
    ),
  );

  const results: Array<OutletRoadDistance<T> | null> =
    new Array(candidates.length).fill(null);
  let nextIndex = 0;
  let hasFailure = false;
  let firstFailure: unknown;

  const worker = async (): Promise<void> => {
    while (true) {
      if (hasFailure) return;

      const index = nextIndex;
      nextIndex += 1;
      if (index >= candidates.length) return;

      const outlet = candidates[index];
      const latitude = outlet.location?.latitude;
      const longitude = outlet.location?.longitude;

      if (
        typeof latitude !== "number" ||
        typeof longitude !== "number"
      ) {
        continue;
      }

      const outletCoordinates = { latitude, longitude };
      const origin = direction === "OUTLET_TO_CUSTOMER"
        ? outletCoordinates
        : customer;
      const destination = direction === "OUTLET_TO_CUSTOMER"
        ? customer
        : outletCoordinates;

      try {
        const distanceKm = await withBoundedRoadDistanceConcurrency(
          () => resolveDistance(origin, destination),
        );

        if (distanceKm === null) {
          continue;
        }

        if (!Number.isFinite(distanceKm) || distanceKm < 0) {
          throw new Error("Road distance resolver returned an invalid distance");
        }

        results[index] = {
          outlet,
          distanceKm,
        };
      } catch (error) {
        if (!hasFailure) {
          hasFailure = true;
          firstFailure = error;
        }
        return;
      }
    }
  };

  const workerCount = Math.min(
    ROAD_DISTANCE_MAX_CONCURRENCY,
    candidates.length,
  );

  await Promise.all(
    Array.from({ length: workerCount }, () => worker()),
  );

  if (hasFailure) {
    throw firstFailure;
  }

  return results.filter(
    (result): result is OutletRoadDistance<T> => result !== null,
  );
};

/**
 * Resolves Google driving road distances for delivery: outlet to customer.
 * Provider failures reject the candidate set; no straight-line fallback is used.
 */
export const getOutletRoadDistances = async <
  T extends OutletWithCoordinates,
>(
  outlets: T[],
  customer: Coordinates,
  resolveDistance: RoadDistanceResolver = getDrivingRouteDistance,
): Promise<OutletRoadDistance<T>[]> =>
  resolveOutletRoadDistances(
    outlets,
    customer,
    "OUTLET_TO_CUSTOMER",
    resolveDistance,
  );

/**
 * Resolves Google driving road distances for Take Away: customer to outlet.
 * Take Away retains its own existing schedule/eligibility rules.
 */
export const getCustomerToOutletRoadDistances = async <
  T extends OutletWithCoordinates,
>(
  outlets: T[],
  customer: Coordinates,
  resolveDistance: RoadDistanceResolver = getDrivingRouteDistance,
): Promise<OutletRoadDistance<T>[]> =>
  resolveOutletRoadDistances(
    outlets,
    customer,
    "CUSTOMER_TO_OUTLET",
    resolveDistance,
  );

export const selectNearestOutletByRoadDistance = <
  T extends OutletWithCoordinates,
>(
  distances: OutletRoadDistance<T>[],
): OutletRoadDistance<T> | null => {
  let nearest: OutletRoadDistance<T> | null = null;

  for (const candidate of distances) {
    if (!nearest || candidate.distanceKm < nearest.distanceKm) {
      nearest = candidate;
    }
  }

  return nearest;
};

export const isRoadDistanceWithinRange = (
  distanceKm: number,
  rangeKm: number,
): boolean =>
  Number.isFinite(distanceKm) &&
  distanceKm >= 0 &&
  Number.isFinite(rangeKm) &&
  rangeKm >= 0 &&
  distanceKm <= rangeKm;

export const roundRoadDistanceKm = (distanceKm: number): number =>
  Number(distanceKm.toFixed(2));
