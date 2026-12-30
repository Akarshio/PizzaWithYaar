import assert from "node:assert/strict";
import test from "node:test";
import {
  getCustomerToOutletRoadDistances,
  getOutletRoadDistances,
  isRoadDistanceWithinRange,
  ROAD_DISTANCE_MAX_CONCURRENCY,
  roundRoadDistanceKm,
  selectNearestOutletByRoadDistance,
} from "../roadDistance.service.js";

const customer = { latitude: 26.65, longitude: 84.90 };

const outlet = (
  id: string,
  latitude: number,
  longitude = 84.9,
) => ({
  _id: id,
  location: { latitude, longitude },
});

test("nearest outlet is selected by Google road distance, not coordinate proximity", async () => {
  const outlets = [
    outlet("geographically-closest", 26.651),
    outlet("road-closest", 26.66),
  ];

  const distances = await getOutletRoadDistances(
    outlets,
    customer,
    async (origin) => origin.latitude < 26.655 ? 8.7 : 4.25,
  );

  const nearest = selectNearestOutletByRoadDistance(distances);
  assert.equal(nearest?.outlet._id, "road-closest");
  assert.equal(nearest?.distanceKm, 4.25);
  assert.equal(roundRoadDistanceKm(nearest!.distanceKm), 4.25);
});

test("outlet origins and customer destination are passed in the correct direction", async () => {
  const expectedOrigin = { latitude: 26.66, longitude: 84.91 };
  let receivedOrigin: { latitude: number; longitude: number } | null = null;
  let receivedDestination: { latitude: number; longitude: number } | null = null;

  await getOutletRoadDistances(
    [outlet("outlet-a", expectedOrigin.latitude, expectedOrigin.longitude)],
    customer,
    async (origin, destination) => {
      receivedOrigin = origin;
      receivedDestination = destination;
      return 3.2;
    },
  );

  assert.deepEqual(receivedOrigin, expectedOrigin);
  assert.deepEqual(receivedDestination, customer);
});

test("Take Away routes from customer origin to outlet destination", async () => {
  const expectedOutlet = { latitude: 26.66, longitude: 84.91 };
  let receivedOrigin: { latitude: number; longitude: number } | null = null;
  let receivedDestination: { latitude: number; longitude: number } | null = null;

  const distances = await getCustomerToOutletRoadDistances(
    [outlet("takeaway-outlet", expectedOutlet.latitude, expectedOutlet.longitude)],
    customer,
    async (origin, destination) => {
      receivedOrigin = origin;
      receivedDestination = destination;
      return 6.35;
    },
  );

  assert.deepEqual(receivedOrigin, customer);
  assert.deepEqual(receivedDestination, expectedOutlet);
  assert.equal(distances[0]?.distanceKm, 6.35);
});

test("delivery and Take Away provider failures reject without a Haversine fallback", async () => {
  const providerFailure = async () => {
    throw new Error("Google driving route unavailable");
  };

  await assert.rejects(
    getOutletRoadDistances([outlet("delivery-outlet", 26.66)], customer, providerFailure),
    /Google driving route unavailable/,
  );
  await assert.rejects(
    getCustomerToOutletRoadDistances([outlet("takeaway-outlet", 26.66)], customer, providerFailure),
    /Google driving route unavailable/,
  );
});

test("route requests use bounded concurrency", async () => {
  const outlets = Array.from({ length: 10 }, (_, index) =>
    outlet(`outlet-${index}`, 20 + index / 100),
  );
  let active = 0;
  let maximumActive = 0;

  const distances = await getOutletRoadDistances(
    outlets,
    customer,
    async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return 5;
    },
  );

  assert.equal(distances.length, outlets.length);
  assert.ok(maximumActive <= ROAD_DISTANCE_MAX_CONCURRENCY);
  assert.equal(maximumActive, ROAD_DISTANCE_MAX_CONCURRENCY);
});

test("invalid outlet coordinates and confirmed no-route results are excluded", async () => {
  let calls = 0;
  const distances = await getOutletRoadDistances(
    [
      outlet("valid-route", 26.66),
      outlet("invalid-latitude", 91),
      outlet("invalid-longitude", 26.67, 181),
      outlet("no-driving-route", 26.68),
    ],
    customer,
    async (origin) => {
      calls += 1;
      return origin.latitude === 26.68 ? null : 7.125;
    },
  );

  assert.equal(calls, 2);
  assert.deepEqual(distances.map((entry) => entry.outlet._id), ["valid-route"]);
});

test("a provider error rejects the whole candidate set instead of selecting from partial routes", async () => {
  await assert.rejects(
    getOutletRoadDistances(
      [outlet("outlet-a", 26.66), outlet("outlet-b", 26.67)],
      customer,
      async () => {
        throw new Error("Google Routes unavailable");
      },
    ),
    /Google Routes unavailable/,
  );
});

test("two-decimal response precision is preserved", () => {
  assert.equal(roundRoadDistanceKm(5.406), 5.41);
  assert.equal(roundRoadDistanceKm(5.404), 5.4);
});


test("global delivery radius rejects road distance beyond its configured range", () => {
  assert.equal(isRoadDistanceWithinRange(5.4, 5), false);
  assert.equal(isRoadDistanceWithinRange(4.99, 5), true);
});

test("active delivery slot range rejects road distance beyond the slot limit", () => {
  assert.equal(isRoadDistanceWithinRange(5.4, 5.39), false);
  assert.equal(isRoadDistanceWithinRange(5.39, 5.39), true);
});


test("the provider concurrency limit is shared across simultaneous customer checks", async () => {
  const outletsA = Array.from({ length: 5 }, (_, index) =>
    outlet(`batch-a-${index}`, 22 + index / 100),
  );
  const outletsB = Array.from({ length: 5 }, (_, index) =>
    outlet(`batch-b-${index}`, 23 + index / 100),
  );
  let active = 0;
  let maximumActive = 0;

  const resolveDistance = async () => {
    active += 1;
    maximumActive = Math.max(maximumActive, active);
    await new Promise((resolve) => setTimeout(resolve, 2));
    active -= 1;
    return 4.2;
  };

  await Promise.all([
    getOutletRoadDistances(outletsA, customer, resolveDistance),
    getOutletRoadDistances(outletsB, customer, resolveDistance),
  ]);

  assert.equal(maximumActive, ROAD_DISTANCE_MAX_CONCURRENCY);
});


test("a route provider failure stops scheduling additional outlets", async () => {
  const outlets = Array.from({ length: 12 }, (_, index) =>
    outlet(`failure-${index}`, 24 + index / 100),
  );
  let calls = 0;

  await assert.rejects(
    getOutletRoadDistances(outlets, customer, async () => {
      calls += 1;
      if (calls === 1) throw new Error("simulated provider outage");
      await new Promise((resolve) => setTimeout(resolve, 2));
      return 5.1;
    }),
    /simulated provider outage/,
  );

  assert.equal(calls, ROAD_DISTANCE_MAX_CONCURRENCY);
});
