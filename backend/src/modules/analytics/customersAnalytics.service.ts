import mongoose, { type PipelineStage } from "mongoose";

import Customer from "../customers/customer.model.js";
import { actualCustomerOrderQuery } from "../orders/customer-order-eligibility.service.js";
import { Order } from "../orders/order.model.js";
import {
  buildMyFeedDatePeriods,
  type MyFeedPreset,
} from "../my-feed/myFeedDateRange.js";

export type CustomerSegmentKey =
  | "new"
  | "repeat"
  | "lapsed"
  | "never_ordered";

export type CustomerSegmentFilter = "all" | CustomerSegmentKey;

export interface CustomerSegmentCounts {
  new: number;
  repeat: number;
  lapsed: number;
  never_ordered: number;
}

export interface CustomerSegmentTrend {
  current: number;
  previous: number;
  change: number;
  changePercent: number | null;
}

export interface CustomerAnalyticsSummary {
  totalCustomers: number;
  newCustomers: number;
  repeatCustomers: number;
  lapsedCustomers: number;
  neverOrderedCustomers: number;
  totalQualifyingOrders: number;
  lifetimeSpend: number;
  segments: CustomerSegmentCounts;
  segmentTrends: Record<CustomerSegmentKey, CustomerSegmentTrend>;
  previousTotalCustomers: number;
}

export interface CustomerAnalyticsListItem {
  id: string;
  name: string;
  maskedPhone: string;
  segment: CustomerSegmentKey;
  source: "Customer App";
  registeredAt: string;
  totalQualifyingOrders: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  lifetimeSpend: number;
  averageDaysBetweenOrders: number | null;
  recencyDays: number | null;
}

export interface CustomersAnalyticsReport {
  timezone: "Asia/Kolkata";
  outletId: string | null;
  generatedAt: string;
  dataScope: "customer_app_qualifying_orders_only";
  segmentScope: string;
  period: {
    preset: MyFeedPreset;
    startAt: string;
    endAt: string;
    label: string;
    asOf: string;
  };
  comparison: {
    startAt: string;
    endAt: string;
    label: string;
    description: string;
    available: boolean;
  };
  summary: CustomerAnalyticsSummary;
  listing: {
    segment: CustomerSegmentFilter;
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
    hasPrevious: boolean;
    hasNext: boolean;
    items: CustomerAnalyticsListItem[];
  };
}

interface CustomerSnapshotRow {
  totalCustomers?: number;
  newCustomers?: number;
  repeatCustomers?: number;
  lapsedCustomers?: number;
  neverOrderedCustomers?: number;
  totalQualifyingOrders?: number;
  lifetimeSpend?: number;
}

interface CustomerSnapshotSummary {
  totalCustomers: number;
  newCustomers: number;
  repeatCustomers: number;
  lapsedCustomers: number;
  neverOrderedCustomers: number;
  totalQualifyingOrders: number;
  lifetimeSpend: number;
}

interface CustomerListingRow {
  customerId: string;
  name?: string;
  phone?: string;
  segment: CustomerSegmentKey;
  registeredAt?: Date;
  totalQualifyingOrders?: number;
  firstOrderAt?: Date | null;
  lastOrderAt?: Date | null;
  lifetimeSpend?: number;
  averageDaysBetweenOrders?: number | null;
  recencyDays?: number | null;
}

interface CustomerAggregateFacet {
  summary?: CustomerSnapshotRow[];
  previousSummary?: CustomerSnapshotRow[];
  listing?: CustomerListingRow[];
  listingTotal?: Array<{ count: number }>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DATE = new Date("9999-12-31T23:59:59.999Z");
const MIN_DATE = new Date(0);
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
const AGGREGATION_MAX_TIME_MS = 20_000;

const roundMoney = (value: unknown): number => {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0;
};

const asCount = (value: unknown): number => {
  const count = Number(value ?? 0);
  return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
};

const normalizeSnapshot = (row?: CustomerSnapshotRow): CustomerSnapshotSummary => {
  const source = row ?? {};
  return {
    totalCustomers: asCount(source.totalCustomers),
    newCustomers: asCount(source.newCustomers),
    repeatCustomers: asCount(source.repeatCustomers),
    lapsedCustomers: asCount(source.lapsedCustomers),
    neverOrderedCustomers: asCount(source.neverOrderedCustomers),
    totalQualifyingOrders: asCount(source.totalQualifyingOrders),
    lifetimeSpend: roundMoney(source.lifetimeSpend),
  };
};

const getSegmentFieldCount = (
  snapshot: CustomerSnapshotSummary,
  segment: CustomerSegmentKey,
) => {
  switch (segment) {
    case "new": return snapshot.newCustomers;
    case "repeat": return snapshot.repeatCustomers;
    case "lapsed": return snapshot.lapsedCustomers;
    case "never_ordered": return snapshot.neverOrderedCustomers;
  }
};

const makeTrend = (current: number, previous: number): CustomerSegmentTrend => ({
  current,
  previous,
  change: current - previous,
  changePercent: previous > 0
    ? Math.round(((current - previous) / previous) * 1000) / 10
    : null,
});

const makeSegmentExpression = (input: {
  orderCount: string;
  firstOrderAt: string;
  lastOrderAt: string;
  recentSince: Date;
}) => ({
  $switch: {
    branches: [
      { case: { $eq: [input.orderCount, 0] }, then: "never_ordered" },
      {
        case: {
          $and: [
            { $eq: [input.orderCount, 1] },
            { $gte: [input.firstOrderAt, input.recentSince] },
          ],
        },
        then: "new",
      },
      {
        case: {
          $and: [
            { $gte: [input.orderCount, 2] },
            { $gte: [input.lastOrderAt, input.recentSince] },
          ],
        },
        then: "repeat",
      },
    ],
    default: "lapsed",
  },
});

const normalizePhone = (value: unknown): string => {
  const digits = typeof value === "string" ? value.replace(/\D/g, "") : "";
  if (!digits) return "Not provided";
  return `•••• ${digits.slice(-4)}`;
};

/**
 * The canonical qualification rule lives in actualCustomerOrderQuery. This
 * removes only its per-customer identity predicate so the exact same source,
 * COD and paid-UPI rules can be applied inside one indexed $lookup per
 * registered Customer record, avoiding an N+1 query and any parallel rule.
 */
const getCanonicalQualifyingOrderFilter = (): Record<string, unknown> => {
  const filter = actualCustomerOrderQuery(new mongoose.Types.ObjectId());
  delete filter.customerId;
  return filter;
};

const buildCustomerSnapshotPipeline = (input: {
  currentEndAt: Date;
  previousEndAt: Date;
  outletId: mongoose.Types.ObjectId | null;
  segment: CustomerSegmentFilter;
  page: number;
  pageSize: number;
}) => {
  const currentRecentSince = new Date(input.currentEndAt.getTime() - 60 * DAY_MS);
  const previousRecentSince = new Date(input.previousEndAt.getTime() - 60 * DAY_MS);
  const canonicalQualifyingOrderFilter = getCanonicalQualifyingOrderFilter();
  const orderMatchParts: Record<string, unknown>[] = [
    canonicalQualifyingOrderFilter,
    { $expr: { $eq: ["$customerId", "$$customerId"] } },
    { createdAt: { $lt: input.currentEndAt } },
  ];

  if (input.outletId) {
    orderMatchParts.push({ outletId: input.outletId });
  }

  const segmentMatch = input.segment === "all"
    ? []
    : [{ $match: { currentSegment: input.segment } }];

  const skip = (input.page - 1) * input.pageSize;
  const previousOrderExists = { $lt: ["$createdAt", input.previousEndAt] };

  return [
    { $match: { createdAt: { $lt: input.currentEndAt } } },
    { $project: { _id: 1, name: 1, phone: 1, createdAt: 1 } },
    {
      $lookup: {
        from: Order.collection.name,
        let: { customerId: "$_id" },
        pipeline: [
          { $match: { $and: orderMatchParts } },
          {
            $group: {
              _id: null,
              currentOrderCount: { $sum: 1 },
              currentFirstOrderAt: { $min: "$createdAt" },
              currentLastOrderAt: { $max: "$createdAt" },
              currentLifetimeSpend: { $sum: { $ifNull: ["$total", 0] } },
              previousOrderCount: {
                $sum: { $cond: [previousOrderExists, 1, 0] },
              },
              previousFirstOrderAt: {
                $min: {
                  $cond: [previousOrderExists, "$createdAt", MAX_DATE],
                },
              },
              previousLastOrderAt: {
                $max: {
                  $cond: [previousOrderExists, "$createdAt", MIN_DATE],
                },
              },
              previousLifetimeSpend: {
                $sum: {
                  $cond: [
                    previousOrderExists,
                    { $ifNull: ["$total", 0] },
                    0,
                  ],
                },
              },
            },
          },
        ],
        as: "orderSummaryRows",
      },
    },
    {
      $addFields: {
        orderSummary: {
          $ifNull: [{ $arrayElemAt: ["$orderSummaryRows", 0] }, {}],
        },
      },
    },
    {
      $addFields: {
        currentOrderCount: { $ifNull: ["$orderSummary.currentOrderCount", 0] },
        currentFirstOrderAt: { $ifNull: ["$orderSummary.currentFirstOrderAt", null] },
        currentLastOrderAt: { $ifNull: ["$orderSummary.currentLastOrderAt", null] },
        currentLifetimeSpend: { $ifNull: ["$orderSummary.currentLifetimeSpend", 0] },
        previousOrderCount: { $ifNull: ["$orderSummary.previousOrderCount", 0] },
        previousFirstOrderAt: {
          $cond: [
            { $gt: [{ $ifNull: ["$orderSummary.previousOrderCount", 0] }, 0] },
            "$orderSummary.previousFirstOrderAt",
            null,
          ],
        },
        previousLastOrderAt: {
          $cond: [
            { $gt: [{ $ifNull: ["$orderSummary.previousOrderCount", 0] }, 0] },
            "$orderSummary.previousLastOrderAt",
            null,
          ],
        },
        previousLifetimeSpend: { $ifNull: ["$orderSummary.previousLifetimeSpend", 0] },
      },
    },
    {
      $addFields: {
        currentSegment: makeSegmentExpression({
          orderCount: "$currentOrderCount",
          firstOrderAt: "$currentFirstOrderAt",
          lastOrderAt: "$currentLastOrderAt",
          recentSince: currentRecentSince,
        }),
        previousSegment: makeSegmentExpression({
          orderCount: "$previousOrderCount",
          firstOrderAt: "$previousFirstOrderAt",
          lastOrderAt: "$previousLastOrderAt",
          recentSince: previousRecentSince,
        }),
      },
    },
    {
      $facet: {
        summary: [
          {
            $group: {
              _id: null,
              totalCustomers: { $sum: 1 },
              newCustomers: { $sum: { $cond: [{ $eq: ["$currentSegment", "new"] }, 1, 0] } },
              repeatCustomers: { $sum: { $cond: [{ $eq: ["$currentSegment", "repeat"] }, 1, 0] } },
              lapsedCustomers: { $sum: { $cond: [{ $eq: ["$currentSegment", "lapsed"] }, 1, 0] } },
              neverOrderedCustomers: { $sum: { $cond: [{ $eq: ["$currentSegment", "never_ordered"] }, 1, 0] } },
              totalQualifyingOrders: { $sum: "$currentOrderCount" },
              lifetimeSpend: { $sum: "$currentLifetimeSpend" },
            },
          },
          { $project: { _id: 0 } },
        ],
        previousSummary: [
          { $match: { createdAt: { $lt: input.previousEndAt } } },
          {
            $group: {
              _id: null,
              totalCustomers: { $sum: 1 },
              newCustomers: { $sum: { $cond: [{ $eq: ["$previousSegment", "new"] }, 1, 0] } },
              repeatCustomers: { $sum: { $cond: [{ $eq: ["$previousSegment", "repeat"] }, 1, 0] } },
              lapsedCustomers: { $sum: { $cond: [{ $eq: ["$previousSegment", "lapsed"] }, 1, 0] } },
              neverOrderedCustomers: { $sum: { $cond: [{ $eq: ["$previousSegment", "never_ordered"] }, 1, 0] } },
              totalQualifyingOrders: { $sum: "$previousOrderCount" },
              lifetimeSpend: { $sum: "$previousLifetimeSpend" },
            },
          },
          { $project: { _id: 0 } },
        ],
        listing: [
          ...segmentMatch,
          { $sort: { currentLastOrderAt: -1, createdAt: -1, _id: 1 } },
          { $skip: skip },
          { $limit: input.pageSize },
          {
            $project: {
              _id: 0,
              customerId: { $toString: "$_id" },
              name: 1,
              phone: 1,
              registeredAt: "$createdAt",
              segment: "$currentSegment",
              totalQualifyingOrders: "$currentOrderCount",
              firstOrderAt: "$currentFirstOrderAt",
              lastOrderAt: "$currentLastOrderAt",
              lifetimeSpend: "$currentLifetimeSpend",
              averageDaysBetweenOrders: {
                $cond: [
                  { $gt: ["$currentOrderCount", 1] },
                  {
                    $divide: [
                      { $subtract: ["$currentLastOrderAt", "$currentFirstOrderAt"] },
                      { $multiply: [{ $subtract: ["$currentOrderCount", 1] }, DAY_MS] },
                    ],
                  },
                  null,
                ],
              },
              recencyDays: {
                $cond: [
                  { $gt: ["$currentOrderCount", 0] },
                  { $divide: [{ $subtract: [input.currentEndAt, "$currentLastOrderAt"] }, DAY_MS] },
                  null,
                ],
              },
            },
          },
        ],
        listingTotal: [
          ...segmentMatch,
          { $count: "count" },
        ],
      },
    },
  ];
};

const toSnapshot = (row?: CustomerSnapshotRow): CustomerSnapshotSummary => normalizeSnapshot(row);

export const getCustomersAnalyticsReport = async (input: {
  preset: MyFeedPreset;
  outletId: string | null;
  customStartDate?: string;
  customEndDate?: string;
  segment?: CustomerSegmentFilter;
  page?: number;
  pageSize?: number;
  now?: Date;
}): Promise<CustomersAnalyticsReport> => {
  const periods = buildMyFeedDatePeriods(
    input.preset,
    input.now ?? new Date(),
    input.customStartDate,
    input.customEndDate,
  );

  const segment = input.segment ?? "all";
  const page = Math.max(1, Math.trunc(input.page ?? 1));
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.trunc(input.pageSize ?? DEFAULT_PAGE_SIZE)),
  );
  const outletObjectId = input.outletId
    ? new mongoose.Types.ObjectId(input.outletId)
    : null;

  const [facets] = await Customer.aggregate<CustomerAggregateFacet>(
    buildCustomerSnapshotPipeline({
      currentEndAt: periods.current.endAt,
      previousEndAt: periods.comparison.endAt,
      outletId: outletObjectId,
      segment,
      page,
      pageSize,
    }) as PipelineStage[],
  )
    .option({ allowDiskUse: true, maxTimeMS: AGGREGATION_MAX_TIME_MS })
    .exec();

  const current = toSnapshot(facets?.summary?.[0]);
  const previous = toSnapshot(facets?.previousSummary?.[0]);
  const segmentKeys: CustomerSegmentKey[] = ["new", "repeat", "lapsed", "never_ordered"];
  const segments: CustomerSegmentCounts = {
    new: current.newCustomers,
    repeat: current.repeatCustomers,
    lapsed: current.lapsedCustomers,
    never_ordered: current.neverOrderedCustomers,
  };
  const segmentTrends = Object.fromEntries(
    segmentKeys.map((key) => [
      key,
      makeTrend(getSegmentFieldCount(current, key), getSegmentFieldCount(previous, key)),
    ]),
  ) as Record<CustomerSegmentKey, CustomerSegmentTrend>;

  const rawItems: CustomerListingRow[] = facets?.listing ?? [];
  const totalItems = asCount(facets?.listingTotal?.[0]?.count);
  const totalPages = totalItems > 0 ? Math.ceil(totalItems / pageSize) : 0;
  const items: CustomerAnalyticsListItem[] = rawItems.map((item: CustomerListingRow) => ({
    id: String(item.customerId),
    name: typeof item.name === "string" && item.name.trim() ? item.name.trim() : "Customer",
    maskedPhone: normalizePhone(item.phone),
    segment: item.segment,
    source: "Customer App",
    registeredAt: item.registeredAt instanceof Date
      ? item.registeredAt.toISOString()
      : new Date(item.registeredAt ?? 0).toISOString(),
    totalQualifyingOrders: asCount(item.totalQualifyingOrders),
    firstOrderAt: item.firstOrderAt ? new Date(item.firstOrderAt).toISOString() : null,
    lastOrderAt: item.lastOrderAt ? new Date(item.lastOrderAt).toISOString() : null,
    lifetimeSpend: roundMoney(item.lifetimeSpend),
    averageDaysBetweenOrders: item.averageDaysBetweenOrders === null || item.averageDaysBetweenOrders === undefined
      ? null
      : Math.round(Number(item.averageDaysBetweenOrders) * 10) / 10,
    recencyDays: item.recencyDays === null || item.recencyDays === undefined
      ? null
      : Math.max(0, Math.round(Number(item.recencyDays) * 10) / 10),
  }));

  return {
    timezone: "Asia/Kolkata",
    outletId: input.outletId,
    generatedAt: new Date().toISOString(),
    dataScope: "customer_app_qualifying_orders_only",
    segmentScope: input.outletId
      ? "All registered Customer records created by the reporting as-of time are included. Segments use qualifying Customer App orders at the selected authorized outlet; Never Ordered means zero qualifying orders at this outlet as of the reporting date."
      : "All registered Customer records created by the reporting as-of time are included. Segments use qualifying Customer App orders across all outlets in the authorized Owner scope.",
    period: {
      preset: periods.preset,
      startAt: periods.current.startAt.toISOString(),
      endAt: periods.current.endAt.toISOString(),
      label: periods.current.label,
      asOf: periods.current.endAt.toISOString(),
    },
    comparison: {
      startAt: periods.comparison.startAt.toISOString(),
      endAt: periods.comparison.endAt.toISOString(),
      label: periods.comparison.label,
      description: periods.comparisonDescription,
      available: true,
    },
    summary: {
      ...current,
      segments,
      segmentTrends,
      previousTotalCustomers: previous.totalCustomers,
    },
    listing: {
      segment,
      page,
      pageSize,
      totalItems,
      totalPages,
      hasPrevious: page > 1,
      hasNext: page < totalPages,
      items,
    },
  };
};
