import assert from "node:assert/strict";
import test from "node:test";

import { buildMyFeedDailySeries } from "../myFeedDailySeries.js";

test("fills missing dates with zero revenue and zero AOV while preserving paid transaction AOV", () => {
  const result = buildMyFeedDailySeries(
    new Date("2026-12-07T18:30:00.000Z"), // 08 Dec 00:00 IST
    new Date("2026-12-10T18:30:00.000Z"), // 11 Dec 00:00 IST (exclusive)
    [
      { date: "2026-12-08", sales: 600, paidOrders: 3 },
      { date: "2026-12-10", sales: 250, paidOrders: 1 },
    ],
  );

  assert.deepEqual(result.dailySales, [
    { date: "2026-12-08", sales: 600 },
    { date: "2026-12-09", sales: 0 },
    { date: "2026-12-10", sales: 250 },
  ]);
  assert.deepEqual(result.dailyAov, [
    { date: "2026-12-08", averageOrderValue: 200, paidOrders: 3 },
    { date: "2026-12-09", averageOrderValue: 0, paidOrders: 0 },
    { date: "2026-12-10", averageOrderValue: 250, paidOrders: 1 },
  ]);
});

test("includes the current IST date for a zero-duration Today-so-far range at midnight", () => {
  const result = buildMyFeedDailySeries(
    new Date("2026-12-06T18:30:00.000Z"),
    new Date("2026-12-06T18:30:00.000Z"),
    [],
  );

  assert.deepEqual(result.dailySales, [
    { date: "2026-12-07", sales: 0 },
  ]);
  assert.deepEqual(result.dailyAov, [
    { date: "2026-12-07", averageOrderValue: 0, paidOrders: 0 },
  ]);
});

test("includes the partial final IST calendar day in an incomplete period", () => {
  const result = buildMyFeedDailySeries(
    new Date("2026-12-07T18:30:00.000Z"), // 08 Dec 00:00 IST
    new Date("2026-12-09T06:30:00.000Z"), // 09 Dec 12:00 IST
    [{ date: "2026-12-09", sales: 120, paidOrders: 2 }],
  );

  assert.deepEqual(result.dailySales.map((item) => item.date), [
    "2026-12-08",
    "2026-12-09",
  ]);
  assert.equal(result.dailyAov[1].averageOrderValue, 60);
});
