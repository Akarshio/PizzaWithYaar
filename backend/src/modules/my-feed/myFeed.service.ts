import mongoose from "mongoose";

import { Order } from "../orders/order.model.js";
import { Payment } from "../payments/payment.model.js";
import { buildMyFeedDailySeries } from "./myFeedDailySeries.js";
import {
  buildMyFeedDatePeriods,
  type MyFeedDatePeriods,
  type MyFeedPreset,
} from "./myFeedDateRange.js";

export interface MyFeedMetricAggregate {
  totalOrders: number;
  paidOrders: number;
  pendingPayments: number;
  cancelledOrders: number;
  revenue: number;
  averageOrderValue: number;
  discountGiven: number;
  cashSales: number;
  upiSales: number;
  cashOrders: number;
  upiOrders: number;
  dailySales: Array<{ date: string; sales: number }>;
  dailyAov: Array<{ date: string; averageOrderValue: number; paidOrders: number }>;
  hasData: boolean;
}

export interface MyFeedReport {
  timezone: "Asia/Kolkata";
  outletId: string | null;
  period: MyFeedDatePeriods["current"] & { preset: MyFeedPreset };
  comparison: MyFeedDatePeriods["comparison"] & { available: boolean; description: string };
  current: MyFeedMetricAggregate;
  previous: MyFeedMetricAggregate;
}

const toObjectId = (outletId: string | null) =>
  outletId ? new mongoose.Types.ObjectId(outletId) : null;

const getMetricsForRange = async (
  startAt: Date,
  endAt: Date,
  outletId: string | null,
): Promise<MyFeedMetricAggregate> => {
  const outletObjectId = toObjectId(outletId);
  const baseOrderQuery = {
    createdAt: { $gte: startAt, $lt: endAt },
    ...(outletObjectId ? { outletId: outletObjectId } : {}),
  };

  const paymentMatch = {
    status: "paid",
    paidAt: { $gte: startAt, $lt: endAt },
    ...(outletObjectId ? { outletId: outletObjectId } : {}),
  };

  const [totalOrders, pendingPayments, cancelledOrders, paymentTotals, dailyPaymentTotals] =
    await Promise.all([
      Order.countDocuments(baseOrderQuery),
      Order.countDocuments({ ...baseOrderQuery, paymentStatus: "pending" }),
      Order.countDocuments({ ...baseOrderQuery, orderStatus: "cancelled" }),
      Payment.aggregate<{
        paidOrders: number;
        revenue: number;
        discountGiven: number;
        cashSales: number;
        upiSales: number;
        cashOrders: number;
        upiOrders: number;
      }>([
        { $match: paymentMatch },
        {
          $lookup: {
            from: Order.collection.name,
            localField: "orderId",
            foreignField: "_id",
            as: "linkedOrder",
          },
        },
        {
          $addFields: {
            linkedOrderDoc: { $arrayElemAt: ["$linkedOrder", 0] },
          },
        },
        {
          $addFields: {
            linkedDiscount: {
              $cond: [
                {
                  $and: [
                    { $ne: ["$linkedOrderDoc", null] },
                    ...(outletObjectId
                      ? [{ $eq: ["$linkedOrderDoc.outletId", outletObjectId] }]
                      : []),
                  ],
                },
                { $ifNull: ["$linkedOrderDoc.discount", 0] },
                0,
              ],
            },
          },
        },
        {
          $group: {
            _id: null,
            paidOrders: { $sum: 1 },
            revenue: { $sum: "$amount" },
            discountGiven: { $sum: "$linkedDiscount" },
            cashSales: {
              $sum: { $cond: [{ $eq: ["$method", "cash"] }, "$amount", 0] },
            },
            upiSales: {
              $sum: { $cond: [{ $eq: ["$method", "upi"] }, "$amount", 0] },
            },
            cashOrders: {
              $sum: { $cond: [{ $eq: ["$method", "cash"] }, 1, 0] },
            },
            upiOrders: {
              $sum: { $cond: [{ $eq: ["$method", "upi"] }, 1, 0] },
            },
          },
        },
        { $project: { _id: 0 } },
      ]),
      Payment.aggregate<{ date: string; sales: number; paidOrders: number }>([
        { $match: paymentMatch },
        {
          $group: {
            _id: {
              $dateToString: {
                format: "%Y-%m-%d",
                date: "$paidAt",
                timezone: "Asia/Kolkata",
              },
            },
            sales: { $sum: "$amount" },
            paidOrders: { $sum: 1 },
          },
        },
        { $sort: { _id: 1 } },
        { $project: { _id: 0, date: "$_id", sales: 1, paidOrders: 1 } },
      ]),
    ]);

  const totals = paymentTotals[0] ?? {
    paidOrders: 0,
    revenue: 0,
    discountGiven: 0,
    cashSales: 0,
    upiSales: 0,
    cashOrders: 0,
    upiOrders: 0,
  };

  const revenue = Number(totals.revenue ?? 0);
  const paidOrders = Number(totals.paidOrders ?? 0);
  const dailySeries = buildMyFeedDailySeries(
    startAt,
    endAt,
    dailyPaymentTotals.map((item: {
      date: string;
      sales: number;
      paidOrders: number;
    }) => ({
      date: item.date,
      sales: Number(item.sales ?? 0),
      paidOrders: Number(item.paidOrders ?? 0),
    })),
  );

  return {
    totalOrders,
    paidOrders,
    pendingPayments,
    cancelledOrders,
    revenue,
    averageOrderValue: paidOrders > 0 ? revenue / paidOrders : 0,
    discountGiven: Number(totals.discountGiven ?? 0),
    cashSales: Number(totals.cashSales ?? 0),
    upiSales: Number(totals.upiSales ?? 0),
    cashOrders: Number(totals.cashOrders ?? 0),
    upiOrders: Number(totals.upiOrders ?? 0),
    dailySales: dailySeries.dailySales,
    dailyAov: dailySeries.dailyAov,
    hasData: totalOrders > 0 || paidOrders > 0,
  };
};

export const getMyFeedReport = async (input: {
  preset: MyFeedPreset;
  outletId: string | null;
  customStartDate?: string;
  customEndDate?: string;
  now?: Date;
}): Promise<MyFeedReport> => {
  const periods = buildMyFeedDatePeriods(
    input.preset,
    input.now ?? new Date(),
    input.customStartDate,
    input.customEndDate,
  );

  const [current, previous] = await Promise.all([
    getMetricsForRange(
      periods.current.startAt,
      periods.current.endAt,
      input.outletId,
    ),
    getMetricsForRange(
      periods.comparison.startAt,
      periods.comparison.endAt,
      input.outletId,
    ),
  ]);

  return {
    timezone: periods.timezone,
    outletId: input.outletId,
    period: {
      ...periods.current,
      preset: periods.preset,
    },
    comparison: {
      ...periods.comparison,
      // The comparison is available whenever the bounded query succeeds.
      // A valid zero-activity period is real data, not an unavailable period.
      available: true,
      description: periods.comparisonDescription,
    },
    current,
    previous,
  };
};
