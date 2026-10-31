import test from "node:test";
import assert from "node:assert/strict";
import { resolvePhoneNumberOfferPushAudienceCustomerIds } from "../phone-number-offer.push-audience.js";
import type { PhoneNumberOfferPushAudienceDataSource } from "../phone-number-offer.push-audience.js";

const fixedNow = new Date("2026-10-31T08:00:00.000Z");

test("Specific Outlet New Customers push uses the configured 7-day audience without outlet-order history", async () => {
  const calls: Array<{ type: string; filter: Record<string, unknown> }> = [];
  const source: PhoneNumberOfferPushAudienceDataSource = {
    findActiveCustomerIds: async (filter) => { calls.push({ type: "customers", filter }); return ["new-customer-a", "new-customer-b"]; },
    findOrderCustomerIds: async (filter) => { calls.push({ type: "orders", filter }); return []; },
    aggregateActualOrders: async () => { throw new Error("aggregate must not be called for new_users"); },
  };
  const customers = await resolvePhoneNumberOfferPushAudienceCustomerIds(
    { scope: "specific_outlet", audience: "new_users", audienceSegment: null },
    source,
    fixedNow,
  );
  assert.deepEqual(customers, ["new-customer-a", "new-customer-b"]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.type, "customers");
  const createdAt = calls[0]?.filter.createdAt as { $gte: Date };
  assert.equal(createdAt.$gte.toISOString(), "2026-10-24T08:00:00.000Z");
  assert.equal("outletId" in calls[0]!.filter, false);
});

test("Specific Outlet Never Ordered push excludes only customers with any actual order, not customers without an order at that outlet", async () => {
  const calls: Array<{ type: string; filter: Record<string, unknown> }> = [];
  const source: PhoneNumberOfferPushAudienceDataSource = {
    findActiveCustomerIds: async (filter) => {
      calls.push({ type: "customers", filter });
      return ["never-ordered-a", "never-ordered-b"];
    },
    findOrderCustomerIds: async (filter) => { calls.push({ type: "orders", filter }); return ["customer-with-order"]; },
    aggregateActualOrders: async () => { throw new Error("aggregate must not be called for never_ordered"); },
  };
  const customers = await resolvePhoneNumberOfferPushAudienceCustomerIds(
    { scope: "specific_outlet", audience: "segment", audienceSegment: "never_ordered" },
    source,
    fixedNow,
  );
  assert.deepEqual(customers, ["never-ordered-a", "never-ordered-b"]);
  assert.equal(calls.length, 2);
  assert.equal(calls[0]?.type, "orders");
  assert.equal(calls[1]?.type, "customers");
  assert.deepEqual((calls[1]?.filter._id as { $nin: string[] }).$nin, ["customer-with-order"]);
  assert.equal("outletId" in calls[0]!.filter, false);
  assert.equal("outletId" in calls[1]!.filter, false);
});
