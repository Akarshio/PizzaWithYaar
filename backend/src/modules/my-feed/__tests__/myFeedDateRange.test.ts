import assert from "node:assert/strict";
import test from "node:test";

import {
  buildMyFeedDatePeriods,
  MyFeedDateRangeError,
} from "../myFeedDateRange.js";

const date = (value: string) => new Date(value);

test("today so far uses Asia/Kolkata midnight and an elapsed-time comparison", () => {
  const result = buildMyFeedDatePeriods(
    "today_so_far",
    date("2026-12-07T06:30:00.000Z"), // 12:00 IST
  );

  assert.equal(result.current.startAt.toISOString(), "2026-12-06T18:30:00.000Z");
  assert.equal(result.current.endAt.toISOString(), "2026-12-07T06:30:00.000Z");
  assert.equal(result.comparison.startAt.toISOString(), "2026-12-05T18:30:00.000Z");
  assert.equal(result.comparison.endAt.toISOString(), "2026-12-06T06:30:00.000Z");
  assert.equal(result.comparisonDescription, "Yesterday, same elapsed time");
});

test("today so far at exact IST midnight returns an empty but valid period", () => {
  const result = buildMyFeedDatePeriods(
    "today_so_far",
    date("2026-12-06T18:30:00.000Z"), // 00:00 IST
  );

  assert.equal(result.current.startAt.toISOString(), "2026-12-06T18:30:00.000Z");
  assert.equal(result.current.endAt.toISOString(), "2026-12-06T18:30:00.000Z");
  assert.equal(result.current.label, "07 Dec 2026");
});

test("week so far begins on Monday in Asia/Kolkata", () => {
  const result = buildMyFeedDatePeriods(
    "week_so_far",
    date("2026-12-09T07:00:00.000Z"), // Wednesday, 12:30 IST
  );

  assert.equal(result.current.startAt.toISOString(), "2026-12-06T18:30:00.000Z");
  assert.equal(result.comparison.startAt.toISOString(), "2026-11-29T18:30:00.000Z");
  assert.equal(result.comparisonDescription, "Last week, equivalent elapsed duration");
  assert.equal(
    result.current.endAt.getTime() - result.current.startAt.getTime(),
    result.comparison.endAt.getTime() - result.comparison.startAt.getTime(),
  );
});

test("last week and last month use complete calendar periods", () => {
  const now = date("2026-12-07T06:30:00.000Z");
  const lastWeek = buildMyFeedDatePeriods("last_week", now);
  const lastMonth = buildMyFeedDatePeriods("last_month", now);
  const monthSoFar = buildMyFeedDatePeriods("month_so_far", now);

  assert.equal(lastWeek.comparisonDescription, "Previous week");
  assert.equal(lastMonth.comparisonDescription, "Previous month");
  assert.equal(monthSoFar.comparisonDescription, "Last month, equivalent elapsed duration");
  assert.equal(lastWeek.current.startAt.toISOString(), "2026-11-29T18:30:00.000Z");
  assert.equal(lastWeek.current.endAt.toISOString(), "2026-12-06T18:30:00.000Z");
  assert.equal(lastMonth.current.startAt.toISOString(), "2026-10-31T18:30:00.000Z");
  assert.equal(lastMonth.current.endAt.toISOString(), "2026-11-30T18:30:00.000Z");
});

test("custom ranges compare the immediately preceding equal-length range", () => {
  const result = buildMyFeedDatePeriods(
    "custom",
    date("2026-12-07T06:30:00.000Z"),
    "2026-12-01",
    "2026-12-03",
  );

  assert.equal(result.current.startAt.toISOString(), "2026-11-30T18:30:00.000Z");
  assert.equal(result.current.endAt.toISOString(), "2026-12-03T18:30:00.000Z");
  assert.equal(result.comparison.startAt.toISOString(), "2026-11-27T18:30:00.000Z");
  assert.equal(result.comparison.endAt.toISOString(), "2026-11-30T18:30:00.000Z");
  assert.equal(result.comparisonDescription, "Immediately preceding equal-length range");
});

test("custom ranges are not silently capped at one year", () => {
  const result = buildMyFeedDatePeriods(
    "custom",
    date("2026-12-07T06:30:00.000Z"),
    "2025-01-01",
    "2026-02-04",
  );

  assert.equal(result.current.startAt.toISOString(), "2024-12-31T18:30:00.000Z");
  assert.equal(result.current.endAt.toISOString(), "2026-02-04T18:30:00.000Z");
});


test("comparison descriptions explicitly identify every approved period comparison", () => {
  const now = date("2026-12-07T06:30:00.000Z");
  const descriptions = {
    today_so_far: buildMyFeedDatePeriods("today_so_far", now).comparisonDescription,
    yesterday: buildMyFeedDatePeriods("yesterday", now).comparisonDescription,
    week_so_far: buildMyFeedDatePeriods("week_so_far", now).comparisonDescription,
    last_week: buildMyFeedDatePeriods("last_week", now).comparisonDescription,
    month_so_far: buildMyFeedDatePeriods("month_so_far", now).comparisonDescription,
    last_month: buildMyFeedDatePeriods("last_month", now).comparisonDescription,
    custom: buildMyFeedDatePeriods("custom", now, "2026-12-01", "2026-12-02").comparisonDescription,
  };

  assert.deepEqual(descriptions, {
    today_so_far: "Yesterday, same elapsed time",
    yesterday: "Previous day",
    week_so_far: "Last week, equivalent elapsed duration",
    last_week: "Previous week",
    month_so_far: "Last month, equivalent elapsed duration",
    last_month: "Previous month",
    custom: "Immediately preceding equal-length range",
  });
});

test("invalid custom date ranges are rejected", () => {
  assert.throws(
    () => buildMyFeedDatePeriods("custom", date("2026-12-07T06:30:00.000Z"), "2026-12-04", "2026-12-03"),
    MyFeedDateRangeError,
  );
  assert.throws(
    () => buildMyFeedDatePeriods("custom", date("2026-12-07T06:30:00.000Z"), "2026-12-31", "2027-01-01"),
    MyFeedDateRangeError,
  );
});
