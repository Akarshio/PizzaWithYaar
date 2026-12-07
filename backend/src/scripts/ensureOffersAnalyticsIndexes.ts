import "dotenv/config";
import mongoose from "mongoose";

import { Order } from "../modules/orders/order.model.js";
import { CouponRedemption } from "../modules/coupons/couponRedemption.model.js";
import { PhoneNumberOfferRedemption } from "../modules/phone-number-offers/phone-number-offer-redemption.model.js";
import AnalyticsEvent from "../modules/analytics/analyticsEvent.model.js";

const ensureOffersAnalyticsIndexes = async () => {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error("MONGODB_URI is required to create Offers Analytics indexes");

  await mongoose.connect(uri);
  try {
    await Promise.all([
      Order.collection.createIndex(
        { source: 1, outletId: 1, createdAt: 1, customerId: 1 },
        { name: "offers_analytics_source_outlet_created_customer_idx" },
      ),
      Order.collection.createIndex(
        { source: 1, customerId: 1, createdAt: 1, _id: 1 },
        { name: "offers_analytics_customer_first_order_idx" },
      ),
      CouponRedemption.collection.createIndex(
        { orderId: 1, couponId: 1, customerId: 1 },
        { name: "offers_analytics_coupon_order_customer_idx" },
      ),
      PhoneNumberOfferRedemption.collection.createIndex(
        { orderId: 1, offerId: 1, customerId: 1 },
        { name: "offers_analytics_phone_offer_order_customer_idx" },
      ),
      AnalyticsEvent.collection.createIndex(
        { eventName: 1, outletId: 1, occurredAt: 1, "properties.offerType": 1, "properties.offerId": 1, analyticsSessionId: 1 },
        { name: "offers_analytics_impression_scope_time_idx" },
      ),
    ]);
  } finally {
    await mongoose.disconnect();
  }
};

ensureOffersAnalyticsIndexes().catch(error => {
  console.error("[OFFERS_ANALYTICS_INDEXES] Migration failed:", error);
  process.exitCode = 1;
});
