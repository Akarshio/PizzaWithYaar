import mongoose, { type PipelineStage } from "mongoose";

import AnalyticsEvent from "./analyticsEvent.model.js";
import OrderAnalyticsAttribution from "./orderAnalyticsAttribution.model.js";
import { actualCustomerOrderQuery } from "../orders/customer-order-eligibility.service.js";
import { Order } from "../orders/order.model.js";
import { Payment } from "../payments/payment.model.js";
import { CouponRedemption } from "../coupons/couponRedemption.model.js";
import { CustomerCoupon } from "../coupons/customerCoupon.model.js";
import { PhoneNumberOfferRedemption } from "../phone-number-offers/phone-number-offer-redemption.model.js";
import { PhoneNumberOffer } from "../phone-number-offers/phone-number-offer.model.js";
import {
  buildMyFeedDatePeriods,
  MyFeedDateRangeError,
  type MyFeedPreset,
} from "../my-feed/myFeedDateRange.js";

type OfferType = "regular_offer" | "customer_coupon" | "phone_number_offer";
type ExposureOfferType = "customer_coupon" | "phone_number_offer";
type DateRange = { startAt: Date; endAt: Date; label: string };

export interface OffersAnalyticsInput {
  preset: MyFeedPreset;
  outletId: string | null;
  customStartDate?: string;
  customEndDate?: string;
}

interface OfferAggregateRow {
  offerType: OfferType;
  offerId: string;
  offerName: string;
  redemptionCount: number;
  ordersGenerated: number;
  newCustomers: number;
  repeatCustomers: number;
}

interface ExposureAggregateRow {
  offerType: ExposureOfferType;
  offerId: string;
  exposedSessions: number;
  impressionEvents: number;
}

interface AttributionAggregateRow {
  offerType: OfferType;
  offerId: string;
  applicationOrders: number;
  attributedOrders: number;
  exposedOrders: number;
  convertedSessions: number;
}


interface SnapshotSummary {
  redemptionCount: number;
  ordersGenerated: number;
  offersWithRedemptions: number;
  newCustomers: number;
  repeatCustomers: number;
  paidOfferOrders: number;
  grossSales: number;
  totalDiscountGiven: number;
  netSalesAfterDiscount: number;
  averageOrderValue: number | null;
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_REPORT_DAYS = 366;
const AGGREGATION_MAX_TIME_MS = 25_000;

const asCount = (value: unknown): number => {
  const count = Number(value ?? 0);
  return Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : 0;
};

const asMoney = (value: unknown): number => {
  const amount = Number(value ?? 0);
  return Number.isFinite(amount) ? Math.round(amount * 100) / 100 : 0;
};

const keyOf = (offerType: string, offerId: string) => `${offerType}:${offerId}`;

/**
 * Reuse the existing qualifying-order definition verbatim. Only its
 * customer-specific predicate is removed so the same source/COD/paid-UPI
 * rules can run in one bounded aggregation over offer orders.
 */
const canonicalCustomerOrderFilter = (): Record<string, unknown> => {
  const filter = actualCustomerOrderQuery(new mongoose.Types.ObjectId());
  delete filter.customerId;
  return filter;
};

const confirmedOfferApplicationStages = () => [
  {
    $lookup: {
      from: CouponRedemption.collection.name,
      let: {
        orderObjectId: "$_id",
        customerObjectId: "$customerId",
        couponObjectId: "$coupon.couponId",
      },
      pipeline: [
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ["$orderId", "$$orderObjectId"] },
                { $eq: ["$customerId", "$$customerObjectId"] },
                { $eq: ["$couponId", "$$couponObjectId"] },
              ],
            },
          },
        },
        { $limit: 1 },
        { $project: { _id: 1 } },
      ],
      as: "confirmedCouponRedemption",
    },
  },
  {
    $lookup: {
      from: PhoneNumberOfferRedemption.collection.name,
      let: {
        orderObjectId: "$_id",
        customerObjectId: "$customerId",
        phoneOfferObjectId: "$phoneNumberOffer.offerId",
      },
      pipeline: [
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ["$orderId", "$$orderObjectId"] },
                { $eq: ["$customerId", "$$customerObjectId"] },
                { $eq: ["$offerId", "$$phoneOfferObjectId"] },
              ],
            },
          },
        },
        { $limit: 1 },
        { $project: { _id: 1 } },
      ],
      as: "confirmedPhoneOfferRedemption",
    },
  },
  {
    $addFields: {
      incentiveApplications: {
        $concatArrays: [
          {
            $cond: [
              { $ne: [{ $ifNull: ["$offer.offerId", null] }, null] },
              [{ type: "regular_offer", offerId: "$offer.offerId", name: "$offer.name" }],
              [],
            ],
          },
          {
            $cond: [
              {
                $and: [
                  { $ne: [{ $ifNull: ["$coupon.couponId", null] }, null] },
                  { $gt: [{ $size: "$confirmedCouponRedemption" }, 0] },
                ],
              },
              [{ type: "customer_coupon", offerId: "$coupon.couponId", name: "$coupon.name" }],
              [],
            ],
          },
          {
            $cond: [
              {
                $and: [
                  { $ne: [{ $ifNull: ["$phoneNumberOffer.offerId", null] }, null] },
                  { $gt: [{ $size: "$confirmedPhoneOfferRedemption" }, 0] },
                ],
              },
              [{ type: "phone_number_offer", offerId: "$phoneNumberOffer.offerId", name: "$phoneNumberOffer.name" }],
              [],
            ],
          },
        ],
      },
    },
  },
];

const qualifyingOfferOrderStages = (range: DateRange, outletId: mongoose.Types.ObjectId | null) => [
  {
    $match: {
      ...canonicalCustomerOrderFilter(),
      customerId: { $type: "objectId" },
      createdAt: { $gte: range.startAt, $lt: range.endAt },
      ...(outletId ? { outletId } : {}),
    },
  },
  // Avoid redemption-record lookups for ordinary Customer App orders that
  // do not have any backend-persisted incentive snapshot.
  {
    $match: {
      $or: [
        { "offer.offerId": { $type: "objectId" } },
        { "coupon.couponId": { $type: "objectId" } },
        { "phoneNumberOffer.offerId": { $type: "objectId" } },
      ],
    },
  },
  ...confirmedOfferApplicationStages(),
  { $match: { $expr: { $gt: [{ $size: "$incentiveApplications" }, 0] } } },
];

const addCustomerOrderClassificationStages = () => [
  {
    $lookup: {
      from: Order.collection.name,
      let: {
        customerObjectId: "$customerId",
        offerOrderCreatedAt: "$createdAt",
        offerOrderObjectId: "$_id",
      },
      pipeline: [
        {
          $match: {
            $and: [
              canonicalCustomerOrderFilter(),
              {
                $expr: {
                  $and: [
                    { $eq: ["$customerId", "$$customerObjectId"] },
                    {
                      $or: [
                        { $lt: ["$createdAt", "$$offerOrderCreatedAt"] },
                        {
                          $and: [
                            { $eq: ["$createdAt", "$$offerOrderCreatedAt"] },
                            { $lte: ["$_id", "$$offerOrderObjectId"] },
                          ],
                        },
                      ],
                    },
                  ],
                },
              },
            ],
          },
        },
        { $sort: { createdAt: 1, _id: 1 } },
        { $limit: 1 },
        { $project: { _id: 1 } },
      ],
      as: "firstQualifyingCustomerOrder",
    },
  },
  {
    $addFields: {
      customerOfferOrderType: {
        $cond: [
          { $eq: ["$_id", { $arrayElemAt: ["$firstQualifyingCustomerOrder._id", 0] }] },
          "new",
          "repeat",
        ],
      },
    },
  },
];

const aggregateOrderSnapshot = async (
  range: DateRange,
  outletId: mongoose.Types.ObjectId | null,
) => {
  const [facet] = await Order.aggregate([
    ...qualifyingOfferOrderStages(range, outletId),
    ...addCustomerOrderClassificationStages(),
    {
      $facet: {
        summary: [
          {
            $group: {
              _id: null,
              orderIds: { $addToSet: "$_id" },
              redemptionCount: { $sum: { $size: "$incentiveApplications" } },
              newCustomerIds: { $addToSet: { $cond: [{ $eq: ["$customerOfferOrderType", "new"] }, "$customerId", null] } },
              repeatCustomerIds: { $addToSet: { $cond: [{ $eq: ["$customerOfferOrderType", "repeat"] }, "$customerId", null] } },
            },
          },
          {
            $project: {
              _id: 0,
              ordersGenerated: { $size: "$orderIds" },
              redemptionCount: 1,
              newCustomers: { $size: { $setDifference: ["$newCustomerIds", [null]] } },
              repeatCustomers: { $size: { $setDifference: ["$repeatCustomerIds", [null]] } },
            },
          },
        ],
        byOffer: [
          { $unwind: "$incentiveApplications" },
          {
            $group: {
              _id: {
                offerType: "$incentiveApplications.type",
                offerId: "$incentiveApplications.offerId",
              },
              offerName: { $first: "$incentiveApplications.name" },
              orderIds: { $addToSet: "$_id" },
              newCustomerIds: { $addToSet: { $cond: [{ $eq: ["$customerOfferOrderType", "new"] }, "$customerId", null] } },
              repeatCustomerIds: { $addToSet: { $cond: [{ $eq: ["$customerOfferOrderType", "repeat"] }, "$customerId", null] } },
            },
          },
          {
            $project: {
              _id: 0,
              offerType: "$_id.offerType",
              offerId: { $toString: "$_id.offerId" },
              offerName: 1,
              redemptionCount: { $size: "$orderIds" },
              ordersGenerated: { $size: "$orderIds" },
              newCustomers: { $size: { $setDifference: ["$newCustomerIds", [null]] } },
              repeatCustomers: { $size: { $setDifference: ["$repeatCustomerIds", [null]] } },
            },
          },
          { $sort: { offerName: 1, offerId: 1 } },
        ],
      },
    },
  ] as PipelineStage[]).option({ allowDiskUse: true, maxTimeMS: AGGREGATION_MAX_TIME_MS });

  return {
    summary: facet?.summary?.[0] ?? {
      ordersGenerated: 0,
      redemptionCount: 0,
      newCustomers: 0,
      repeatCustomers: 0,
    },
    offers: (facet?.byOffer ?? []) as OfferAggregateRow[],
  };
};

const aggregateOfferExposures = async (
  range: DateRange,
  outletId: mongoose.Types.ObjectId | null,
): Promise<ExposureAggregateRow[]> => AnalyticsEvent.aggregate([
  {
    $match: {
      eventName: "offer_impression",
      source: "customer_app",
      occurredAt: { $gte: range.startAt, $lt: range.endAt },
      "properties.offerId": { $type: "string" },
      "properties.offerType": { $in: ["customer_coupon", "phone_number_offer"] },
      ...(outletId ? { outletId } : {}),
    },
  },
  {
    $group: {
      _id: { offerType: "$properties.offerType", offerId: "$properties.offerId" },
      sessions: { $addToSet: "$analyticsSessionId" },
      impressionEvents: { $sum: 1 },
    },
  },
  {
    $project: {
      _id: 0,
      offerType: "$_id.offerType",
      offerId: "$_id.offerId",
      exposedSessions: { $size: "$sessions" },
      impressionEvents: 1,
    },
  },
]).option({ allowDiskUse: true, maxTimeMS: AGGREGATION_MAX_TIME_MS });

const aggregateExposureAttribution = async (
  range: DateRange,
  outletId: mongoose.Types.ObjectId | null,
): Promise<AttributionAggregateRow[]> => Order.aggregate([
  ...qualifyingOfferOrderStages(range, outletId),
  { $unwind: "$incentiveApplications" },
  {
    $lookup: {
      from: OrderAnalyticsAttribution.collection.name,
      let: {
        orderObjectId: "$_id",
        orderOutletId: "$outletId",
        orderCustomerId: "$customerId",
      },
      pipeline: [
        {
          $match: {
            source: "customer_app",
            $expr: {
              $and: [
                { $eq: ["$orderObjectId", "$$orderObjectId"] },
                { $eq: ["$outletId", "$$orderOutletId"] },
                { $eq: ["$customerId", "$$orderCustomerId"] },
              ],
            },
          },
        },
        { $limit: 1 },
        { $project: { _id: 0, analyticsSessionId: 1 } },
      ],
      as: "verifiedOrderAttribution",
    },
  },
  { $unwind: { path: "$verifiedOrderAttribution", preserveNullAndEmptyArrays: true } },
  {
    $lookup: {
      from: AnalyticsEvent.collection.name,
      let: {
        sessionId: "$verifiedOrderAttribution.analyticsSessionId",
        offerObjectId: "$incentiveApplications.offerId",
        offerType: "$incentiveApplications.type",
        orderOutletId: "$outletId",
        orderCreatedAt: "$createdAt",
      },
      pipeline: [
        {
          $match: {
            eventName: "offer_impression",
            source: "customer_app",
            occurredAt: { $gte: range.startAt, $lt: range.endAt },
            $expr: {
              $and: [
                { $eq: ["$analyticsSessionId", "$$sessionId"] },
                { $eq: ["$outletId", "$$orderOutletId"] },
                { $eq: ["$properties.offerId", { $toString: "$$offerObjectId" }] },
                { $eq: ["$properties.offerType", "$$offerType"] },
                { $lte: ["$occurredAt", "$$orderCreatedAt"] },
              ],
            },
          },
        },
        { $limit: 1 },
        { $project: { _id: 1 } },
      ],
      as: "matchingExposure",
    },
  },
  {
    $group: {
      _id: {
        offerType: "$incentiveApplications.type",
        offerId: "$incentiveApplications.offerId",
      },
      applicationOrderIds: { $addToSet: "$_id" },
      attributedOrderIds: {
        $addToSet: {
          $cond: [
            { $ne: [{ $ifNull: ["$verifiedOrderAttribution.analyticsSessionId", null] }, null] },
            "$_id",
            null,
          ],
        },
      },
      exposedOrderIds: {
        $addToSet: { $cond: [{ $gt: [{ $size: "$matchingExposure" }, 0] }, "$_id", null] },
      },
      convertedSessionIds: {
        $addToSet: {
          $cond: [
            { $gt: [{ $size: "$matchingExposure" }, 0] },
            "$verifiedOrderAttribution.analyticsSessionId",
            null,
          ],
        },
      },
    },
  },
  {
    $project: {
      _id: 0,
      offerType: "$_id.offerType",
      offerId: { $toString: "$_id.offerId" },
      applicationOrders: { $size: "$applicationOrderIds" },
      attributedOrders: { $size: { $setDifference: ["$attributedOrderIds", [null]] } },
      exposedOrders: { $size: { $setDifference: ["$exposedOrderIds", [null]] } },
      convertedSessions: { $size: { $setDifference: ["$convertedSessionIds", [null]] } },
    },
  },
] as PipelineStage[]).option({ allowDiskUse: true, maxTimeMS: AGGREGATION_MAX_TIME_MS });

const aggregateOfferFinancials = async (
  range: DateRange,
  outletId: mongoose.Types.ObjectId | null,
) => Payment.aggregate([
  {
    $match: {
      status: "paid",
      paidAt: { $gte: range.startAt, $lt: range.endAt },
      ...(outletId ? { outletId } : {}),
    },
  },
  // A retry may leave more than one paid payment record. The existing My Feed
  // basis is Payment.paidAt/amount; this selects one deterministic paid record
  // per order before joining the order, so amounts are never summed twice.
  { $sort: { orderId: 1, paidAt: 1, _id: 1 } },
  {
    $group: {
      _id: "$orderId",
      paidAmount: { $first: "$amount" },
      paymentOutletId: { $first: "$outletId" },
      paidAt: { $first: "$paidAt" },
    },
  },
  {
    $lookup: {
      from: Order.collection.name,
      let: { orderObjectId: "$_id", paymentOutletId: "$paymentOutletId" },
      pipeline: [
        {
          $match: {
            $expr: {
              $and: [
                { $eq: ["$_id", "$$orderObjectId"] },
                { $eq: ["$outletId", "$$paymentOutletId"] },
              ],
            },
          },
        },
        { $limit: 1 },
      ],
      as: "linkedOrder",
    },
  },
  { $unwind: "$linkedOrder" },
  {
    $replaceRoot: {
      newRoot: {
        $mergeObjects: ["$linkedOrder", { _paidAmount: "$paidAmount", _paidAt: "$paidAt" }],
      },
    },
  },
  {
    $match: {
      ...canonicalCustomerOrderFilter(),
      customerId: { $type: "objectId" },
    },
  },
  ...confirmedOfferApplicationStages(),
  { $match: { $expr: { $gt: [{ $size: "$incentiveApplications" }, 0] } } },
  {
    $facet: {
      summary: [
        {
          $group: {
            _id: null,
            paidOrders: { $sum: 1 },
            netSales: { $sum: "$_paidAmount" },
            discountGiven: { $sum: { $ifNull: ["$discount", 0] } },
            grossSales: { $sum: { $add: ["$_paidAmount", { $ifNull: ["$discount", 0] }] } },
          },
        },
        { $project: { _id: 0, paidOrders: 1, netSales: 1, discountGiven: 1, grossSales: 1 } },
      ],
      byOffer: [
        // If one order combines multiple tracked incentives, or a tracked
        // incentive with a Featured Collection promotion, its order-level
        // discount cannot be allocated reliably to one offer.
        {
          $match: {
            $expr: {
              $and: [
                { $eq: [{ $size: "$incentiveApplications" }, 1] },
                { $eq: [{ $size: { $ifNull: ["$collectionPromotions", []] } }, 0] },
              ],
            },
          },
        },
        { $unwind: "$incentiveApplications" },
        {
          $group: {
            _id: {
              offerType: "$incentiveApplications.type",
              offerId: "$incentiveApplications.offerId",
            },
            offerName: { $first: "$incentiveApplications.name" },
            paidOrders: { $sum: 1 },
            netSales: { $sum: "$_paidAmount" },
            discountGiven: { $sum: { $ifNull: ["$discount", 0] } },
            grossSales: { $sum: { $add: ["$_paidAmount", { $ifNull: ["$discount", 0] }] } },
          },
        },
        {
          $project: {
            _id: 0,
            offerType: "$_id.offerType",
            offerId: { $toString: "$_id.offerId" },
            offerName: 1,
            paidOrders: 1,
            netSales: 1,
            discountGiven: 1,
            grossSales: 1,
          },
        },
      ],
      multiIncentive: [
        {
          $match: {
            $expr: {
              $or: [
                { $gt: [{ $size: "$incentiveApplications" }, 1] },
                { $gt: [{ $size: { $ifNull: ["$collectionPromotions", []] } }, 0] },
              ],
            },
          },
        },
        { $unwind: "$incentiveApplications" },
        {
          $group: {
            _id: {
              offerType: "$incentiveApplications.type",
              offerId: "$incentiveApplications.offerId",
            },
            orderIds: { $addToSet: "$_id" },
          },
        },
        {
          $project: {
            _id: 0,
            offerType: "$_id.offerType",
            offerId: { $toString: "$_id.offerId" },
            unallocatedPaidOrders: { $size: "$orderIds" },
          },
        },
      ],
    },
  },
]).option({ allowDiskUse: true, maxTimeMS: AGGREGATION_MAX_TIME_MS });

const loadExposureOnlyOfferNames = async (
  exposures: ExposureAggregateRow[],
  knownOfferKeys: Set<string>,
): Promise<Map<string, string>> => {
  const couponIds = exposures
    .filter(row => row.offerType === "customer_coupon" && !knownOfferKeys.has(keyOf(row.offerType, row.offerId)))
    .map(row => new mongoose.Types.ObjectId(row.offerId));
  const phoneOfferIds = exposures
    .filter(row => row.offerType === "phone_number_offer" && !knownOfferKeys.has(keyOf(row.offerType, row.offerId)))
    .map(row => new mongoose.Types.ObjectId(row.offerId));

  const [coupons, phoneOffers] = await Promise.all([
    couponIds.length
      ? CustomerCoupon.find({ _id: { $in: couponIds } }).select({ name: 1 }).lean()
      : Promise.resolve([]),
    phoneOfferIds.length
      ? PhoneNumberOffer.find({ _id: { $in: phoneOfferIds } }).select({ name: 1 }).lean()
      : Promise.resolve([]),
  ]);

  const result = new Map<string, string>();
  coupons.forEach((item: any) => result.set(keyOf("customer_coupon", String(item._id)), item.name));
  phoneOffers.forEach((item: any) => result.set(keyOf("phone_number_offer", String(item._id)), item.name));
  return result;
};

const buildSnapshot = async (range: DateRange, outletId: mongoose.Types.ObjectId | null) => {
  const [orders, exposureRows, attributionRows, financialFacets] = await Promise.all([
    aggregateOrderSnapshot(range, outletId),
    aggregateOfferExposures(range, outletId),
    aggregateExposureAttribution(range, outletId),
    aggregateOfferFinancials(range, outletId),
  ]);

  const financial = financialFacets?.[0] ?? {};
  const financialSummary = financial.summary?.[0] ?? {};
  const byOffer = new Map<string, any>();

  const ensureRow = (offerType: string, offerId: string) => {
    const key = keyOf(offerType, offerId);
    let row = byOffer.get(key);
    if (!row) {
      row = {
        key,
        offerId,
        offerType,
        offerName: "Offer name unavailable",
        redemptionCount: 0,
        ordersGenerated: 0,
        newCustomers: 0,
        repeatCustomers: 0,
        exposure: null,
        attribution: null,
        financial: null,
        unallocatedMultiIncentivePaidOrders: 0,
      };
      byOffer.set(key, row);
    }
    return row;
  };

  for (const row of orders.offers) {
    const target = ensureRow(row.offerType, row.offerId);
    target.offerName = row.offerName || target.offerName;
    target.redemptionCount = asCount(row.redemptionCount);
    target.ordersGenerated = asCount(row.ordersGenerated);
    target.newCustomers = asCount(row.newCustomers);
    target.repeatCustomers = asCount(row.repeatCustomers);
  }

  for (const row of exposureRows) {
    const target = ensureRow(row.offerType, row.offerId);
    target.exposure = {
      exposedSessions: asCount(row.exposedSessions),
      impressionEvents: asCount(row.impressionEvents),
    };
  }

  for (const row of attributionRows) {
    const target = ensureRow(row.offerType, row.offerId);
    target.attribution = {
      applicationOrders: asCount(row.applicationOrders),
      attributedOrders: asCount(row.attributedOrders),
      exposedOrders: asCount(row.exposedOrders),
      convertedSessions: asCount(row.convertedSessions),
    };
  }

  for (const row of financial.byOffer ?? []) {
    const target = ensureRow(row.offerType, row.offerId);
    target.offerName = row.offerName || target.offerName;
    target.financial = {
      paidOrders: asCount(row.paidOrders),
      grossSales: asMoney(row.grossSales),
      discountGiven: asMoney(row.discountGiven),
      netSales: asMoney(row.netSales),
    };
  }

  for (const row of financial.multiIncentive ?? []) {
    const target = ensureRow(row.offerType, row.offerId);
    target.unallocatedMultiIncentivePaidOrders = asCount(row.unallocatedPaidOrders);
  }

  const missingNames = await loadExposureOnlyOfferNames(exposureRows, new Set(orders.offers.map(row => keyOf(row.offerType, row.offerId))));
  for (const [key, row] of byOffer) {
    if (row.offerName === "Offer name unavailable") {
      row.offerName = missingNames.get(key) ?? row.offerName;
    }

    const exposedSessions = row.exposure?.exposedSessions ?? 0;
    const attribution = row.attribution;
    const attributionComplete = row.ordersGenerated === 0 || Boolean(
      attribution &&
      attribution.applicationOrders === row.ordersGenerated &&
      attribution.attributedOrders === row.ordersGenerated &&
      attribution.exposedOrders === row.ordersGenerated,
    );
    if (exposedSessions > 0 && attributionComplete) {
      const convertedSessions = Math.min(exposedSessions, asCount(attribution?.convertedSessions));
      row.redemptionRate = {
        status: "available",
        ratePercent: Math.round((convertedSessions / exposedSessions) * 1000) / 10,
        convertedSessions,
        exposedSessions,
        numeratorDefinition: "Unique analytics sessions with a backend-confirmed order application for this offer, joined through that order's verified original analyticsSessionId.",
        denominatorDefinition: "Unique analytics sessions with at least one genuine offer_impression for this offer in the same outlet and reporting period.",
      };
    } else {
      row.redemptionRate = {
        status: "unavailable",
        ratePercent: null,
        convertedSessions: null,
        exposedSessions: exposedSessions > 0 ? exposedSessions : null,
        numeratorDefinition: "Unique analytics sessions with a backend-confirmed offer application.",
        denominatorDefinition: "Unique analytics sessions with a genuine offer impression.",
        reason: exposedSessions === 0
          ? row.offerType === "regular_offer"
            ? "No identifiable customer-facing impression is recorded for regular automatic offers."
            : "No genuine qualifying offer impression was recorded for this offer in the selected period."
          : "One or more confirmed offer orders cannot be joined to a same-period impression through verified order analytics attribution.",
      };
    }

    const multiIncentivePaidOrders = row.unallocatedMultiIncentivePaidOrders;
    const financialComplete = multiIncentivePaidOrders === 0;
    const paid = row.financial;
    row.financial = financialComplete
      ? {
          available: true,
          paidOrders: paid?.paidOrders ?? 0,
          grossSales: paid?.grossSales ?? 0,
          discountGiven: paid?.discountGiven ?? 0,
          netSales: paid?.netSales ?? 0,
          averageOrderValue: paid && paid.paidOrders > 0 ? asMoney(paid.netSales / paid.paidOrders) : null,
          basis: "Only paid orders carrying exactly one confirmed incentive are attributed per offer. Multi-incentive orders are excluded from per-offer financial allocation.",
        }
      : {
          available: false,
          paidOrders: null,
          grossSales: null,
          discountGiven: null,
          netSales: null,
          averageOrderValue: null,
          unallocatedMultiIncentivePaidOrders: multiIncentivePaidOrders,
          basis: "Per-offer financial allocation is unavailable because this offer appears on paid orders with multiple incentives or a Featured Collection promotion, and the persisted order-level discount cannot be allocated reliably.",
        };
  }

  const orderSummary = orders.summary;
  const totalPaidOrders = asCount(financialSummary.paidOrders);
  const netSales = asMoney(financialSummary.netSales);
  const totalSummary: SnapshotSummary = {
    redemptionCount: asCount(orderSummary.redemptionCount),
    ordersGenerated: asCount(orderSummary.ordersGenerated),
    offersWithRedemptions: orders.offers.length,
    newCustomers: asCount(orderSummary.newCustomers),
    repeatCustomers: asCount(orderSummary.repeatCustomers),
    paidOfferOrders: totalPaidOrders,
    grossSales: asMoney(financialSummary.grossSales),
    totalDiscountGiven: asMoney(financialSummary.discountGiven),
    netSalesAfterDiscount: netSales,
    averageOrderValue: totalPaidOrders > 0 ? asMoney(netSales / totalPaidOrders) : null,
  };

  return {
    summary: totalSummary,
    offers: [...byOffer.values()].sort((a, b) => String(a.offerName).localeCompare(String(b.offerName))),
  };
};

export const getOffersAnalyticsReport = async (input: OffersAnalyticsInput) => {
  if (input.outletId && !mongoose.isValidObjectId(input.outletId)) {
    throw new MyFeedDateRangeError("Invalid outlet selection");
  }

  const periods = buildMyFeedDatePeriods(
    input.preset,
    new Date(),
    input.customStartDate,
    input.customEndDate,
  );
  const currentDays = (periods.current.endAt.getTime() - periods.current.startAt.getTime()) / DAY_MS;
  if (currentDays > MAX_REPORT_DAYS) {
    throw new MyFeedDateRangeError(`Custom reporting ranges cannot exceed ${MAX_REPORT_DAYS} days`);
  }

  const outletObjectId = input.outletId ? new mongoose.Types.ObjectId(input.outletId) : null;
  const current = await buildSnapshot(periods.current, outletObjectId);
  const previous = await buildSnapshot(periods.comparison, outletObjectId);

  return {
    timezone: "Asia/Kolkata" as const,
    outletId: input.outletId,
    generatedAt: new Date().toISOString(),
    dataScope: "customer_app_confirmed_offer_applications_only" as const,
    period: {
      preset: periods.preset,
      startAt: periods.current.startAt.toISOString(),
      endAt: periods.current.endAt.toISOString(),
      label: periods.current.label,
    },
    comparison: {
      startAt: periods.comparison.startAt.toISOString(),
      endAt: periods.comparison.endAt.toISOString(),
      label: periods.comparison.label,
      description: periods.comparisonDescription,
      available: true,
      summary: previous.summary,
    },
    dateBases: {
      ordersAndRedemptions: "Order.createdAt",
      financials: "Payment.paidAt",
    },
    financialDefinitions: {
      grossSales: "Confirmed paid Payment.amount plus the existing Order.discount. Payment.amount retains the existing My Feed delivery-charge treatment.",
      totalDiscountGiven: "Existing Order.discount summed once per distinct paid offer-generated order. The full stored order discount is reported; when a Featured Collection promotion is also present it is not allocated to an individual offer.",
      netSalesAfterDiscount: "Confirmed paid Payment.amount summed once per distinct offer-generated order.",
      averageOrderValue: "Net paid sales divided by distinct paid offer-generated orders.",
      multiIncentiveOrders: "Included once in overall financial totals; excluded from individual offer financial allocation when more than one tracked incentive or a Featured Collection promotion is attached.",
    },
    customerClassification: {
      new: "Offer order is the customer's first qualifying Customer App order under actualCustomerOrderQuery.",
      repeat: "At least one earlier qualifying Customer App order exists before the offer order; same-timestamp orders are ordered deterministically by Order._id.",
      qualifyingOrders: "actualCustomerOrderQuery: Customer App COD orders and UPI orders with paymentStatus=paid. Later cancellation/refund does not remove a previously paid UPI order from this definition.",
      distinctCounts: "Distinct customer IDs classified at each offer order date. A customer may be counted as New and Repeat in the same reporting window if their first and later qualifying offer orders both occur in that window.",
    },
    redemptionRateDefinition: {
      numerator: "Unique analytics sessions with a backend-confirmed application for the same offer, joined through OrderAnalyticsAttribution.analyticsSessionId.",
      denominator: "Unique analytics sessions with a genuine offer_impression for the same offer, type, outlet and reporting period.",
      availability: "Unavailable unless the report can verify a same-period offer impression before every confirmed application order and a verified order-to-session attribution.",
    },
    summary: current.summary,
    offers: current.offers,
  };
};
