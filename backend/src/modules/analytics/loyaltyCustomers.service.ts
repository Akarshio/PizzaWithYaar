import mongoose, { type PipelineStage } from "mongoose";

import Customer from "../customers/customer.model.js";
import { actualCustomerOrderQuery } from "../orders/customer-order-eligibility.service.js";
import { Order } from "../orders/order.model.js";

export type LoyaltyCustomerSort =
  | "lowest_orders"
  | "highest_orders"
  | "most_frequent";

export interface LoyaltyCustomerListItem {
  id: string;
  name: string;
  phone: string;
  totalOrders: number;
  lifetimeSpend: number;
  firstOrderAt: string | null;
  lastOrderAt: string | null;
  averageGapDays: number | null;
  ordersLast90Days: number;
}

export interface LoyaltyCustomersReport {
  generatedAt: string;
  outletId: string | null;
  sort: LoyaltyCustomerSort;
  dataScope: "qualifying_customer_app_orders_only";
  summary: {
    totalCustomers: number;
    totalOrders: number;
    lifetimeSpend: number;
  };
  pagination: {
    page: number;
    pageSize: number;
    totalItems: number;
    totalPages: number;
    hasPrevious: boolean;
    hasNext: boolean;
  };
  items: LoyaltyCustomerListItem[];
}

interface LoyaltyAggregateItem {
  id?: string;
  name?: string;
  phone?: string;
  totalOrders?: number;
  lifetimeSpend?: number;
  firstOrderAt?: Date | string | null;
  lastOrderAt?: Date | string | null;
  averageGapDays?: number | null;
  ordersLast90Days?: number;
}

interface LoyaltyAggregateResult {
  items?: LoyaltyAggregateItem[];
  total?: Array<{ count?: number }>;
  summary?: Array<{
    totalCustomers?: number;
    totalOrders?: number;
    lifetimeSpend?: number;
  }>;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 50;
const MAX_PAGE = 10_000;
const AGGREGATION_MAX_TIME_MS = 20_000;
const NO_REPEAT_GAP_SORT_VALUE = 9_000_000_000_000;

const asCount = (value: unknown): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.max(0, Math.trunc(parsed)) : 0;
};

const roundMoney = (value: unknown): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.round(parsed * 100) / 100 : 0;
};

const toIsoOrNull = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const getQualifyingOrderFilter = (): Record<string, unknown> => {
  // Keep this page aligned with the canonical customer order definition used
  // by coupons, customer analytics, and customer eligibility checks.
  const filter = actualCustomerOrderQuery(new mongoose.Types.ObjectId());
  delete filter.customerId;
  return filter;
};

const sortFor = (sort: LoyaltyCustomerSort): Record<string, 1 | -1> => {
  switch (sort) {
    case "lowest_orders":
      return { totalOrders: 1, lastOrderAt: 1, _id: 1 };
    case "most_frequent":
      // The shortest average gap between repeat purchases ranks first.
      // One-time customers are sorted after repeat customers.
      return { frequencyGapSort: 1, totalOrders: -1, lastOrderAt: -1, _id: 1 };
    case "highest_orders":
    default:
      return { totalOrders: -1, lastOrderAt: -1, _id: 1 };
  }
};

const buildPipeline = (input: {
  outletId: mongoose.Types.ObjectId | null;
  sort: LoyaltyCustomerSort;
  page: number;
  pageSize: number;
  now: Date;
}): PipelineStage[] => {
  const match: Record<string, unknown> = {
    ...getQualifyingOrderFilter(),
    customerId: { $type: "objectId" },
  };

  if (input.outletId) {
    match.outletId = input.outletId;
  }

  const recentSince = new Date(input.now.getTime() - 90 * DAY_MS);
  const skip = (input.page - 1) * input.pageSize;
  const averageGapExpression = {
    $cond: [
      { $gt: ["$totalOrders", 1] },
      {
        $divide: [
          { $subtract: ["$lastOrderAt", "$firstOrderAt"] },
          { $multiply: [{ $subtract: ["$totalOrders", 1] }, DAY_MS] },
        ],
      },
      null,
    ],
  };

  return [
    { $match: match },
    // Keep only fields needed for aggregation; customer details are joined
    // after pagination so the API never materializes full order documents.
    { $project: { customerId: 1, total: 1, createdAt: 1 } },
    {
      $group: {
        _id: "$customerId",
        totalOrders: { $sum: 1 },
        lifetimeSpend: { $sum: { $ifNull: ["$total", 0] } },
        firstOrderAt: { $min: "$createdAt" },
        lastOrderAt: { $max: "$createdAt" },
        ordersLast90Days: {
          $sum: { $cond: [{ $gte: ["$createdAt", recentSince] }, 1, 0] },
        },
      },
    },
    {
      $addFields: {
        averageGapDays: averageGapExpression,
        frequencyGapSort: {
          $ifNull: [averageGapExpression, NO_REPEAT_GAP_SORT_VALUE],
        },
      },
    },
    {
      $facet: {
        items: [
          { $sort: sortFor(input.sort) },
          { $skip: skip },
          { $limit: input.pageSize },
          {
            $lookup: {
              from: Customer.collection.name,
              localField: "_id",
              foreignField: "_id",
              pipeline: [{ $project: { _id: 0, name: 1, phone: 1 } }],
              as: "customer",
            },
          },
          {
            $unwind: {
              path: "$customer",
              preserveNullAndEmptyArrays: true,
            },
          },
          {
            $project: {
              _id: 0,
              id: { $toString: "$_id" },
              name: { $ifNull: ["$customer.name", "Customer"] },
              phone: { $ifNull: ["$customer.phone", ""] },
              totalOrders: 1,
              lifetimeSpend: 1,
              firstOrderAt: 1,
              lastOrderAt: 1,
              averageGapDays: 1,
              ordersLast90Days: 1,
            },
          },
        ],
        total: [{ $count: "count" }],
        summary: [
          {
            $group: {
              _id: null,
              totalCustomers: { $sum: 1 },
              totalOrders: { $sum: "$totalOrders" },
              lifetimeSpend: { $sum: "$lifetimeSpend" },
            },
          },
          { $project: { _id: 0 } },
        ],
      },
    },
  ];
};

export const getLoyaltyCustomersReport = async (input: {
  outletId: string | null;
  sort: LoyaltyCustomerSort;
  page?: number;
  pageSize?: number;
  now?: Date;
}): Promise<LoyaltyCustomersReport> => {
  const page = Math.min(MAX_PAGE, Math.max(1, Math.trunc(input.page ?? 1)));
  const pageSize = Math.min(
    MAX_PAGE_SIZE,
    Math.max(1, Math.trunc(input.pageSize ?? DEFAULT_PAGE_SIZE)),
  );
  const outletObjectId = input.outletId
    ? new mongoose.Types.ObjectId(input.outletId)
    : null;

  const [result] = await Order.aggregate<LoyaltyAggregateResult>(
    buildPipeline({
      outletId: outletObjectId,
      sort: input.sort,
      page,
      pageSize,
      now: input.now ?? new Date(),
    }),
  )
    .option({ allowDiskUse: true, maxTimeMS: AGGREGATION_MAX_TIME_MS })
    .exec();

  const totalItems = asCount(result?.total?.[0]?.count);
  const summary = result?.summary?.[0];
  const items: LoyaltyCustomerListItem[] = (result?.items ?? []).map((item) => ({
    id: String(item.id ?? ""),
    name: typeof item.name === "string" && item.name.trim()
      ? item.name.trim()
      : "Customer",
    phone: typeof item.phone === "string" ? item.phone : "",
    totalOrders: asCount(item.totalOrders),
    lifetimeSpend: roundMoney(item.lifetimeSpend),
    firstOrderAt: toIsoOrNull(item.firstOrderAt),
    lastOrderAt: toIsoOrNull(item.lastOrderAt),
    averageGapDays: item.averageGapDays === null || item.averageGapDays === undefined
      ? null
      : Math.max(0, Math.round(Number(item.averageGapDays) * 10) / 10),
    ordersLast90Days: asCount(item.ordersLast90Days),
  }));

  const totalPages = totalItems > 0 ? Math.ceil(totalItems / pageSize) : 0;

  return {
    generatedAt: new Date().toISOString(),
    outletId: input.outletId,
    sort: input.sort,
    dataScope: "qualifying_customer_app_orders_only",
    summary: {
      totalCustomers: asCount(summary?.totalCustomers),
      totalOrders: asCount(summary?.totalOrders),
      lifetimeSpend: roundMoney(summary?.lifetimeSpend),
    },
    pagination: {
      page,
      pageSize,
      totalItems,
      totalPages,
      hasPrevious: page > 1 && totalPages > 0,
      hasNext: page < totalPages,
    },
    items,
  };
};
