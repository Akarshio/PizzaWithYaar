import type { IPhoneNumberOffer } from "./phone-number-offer.model.js";

/**
 * “Actual order” exactly matches the existing customer-order eligibility rule:
 * customer_app orders with a non-null customerId, where non-UPI orders count
 * and UPI orders count only after paymentStatus=paid.
 */
export const actualOrderMatch = {
  source: "customer_app",
  customerId: { $ne: null },
  $or: [
    { paymentMethod: { $ne: "upi" } },
    { paymentMethod: "upi", paymentStatus: "paid" },
  ],
};

export type PhoneNumberOfferPushCustomerId = string | { toString(): string };
type AudienceOffer = Pick<IPhoneNumberOffer, "audience" | "audienceSegment"> &
  Partial<Pick<IPhoneNumberOffer, "scope" | "outletId">>;
type CustomerFilter = Record<string, unknown>;
type OrderFilter = Record<string, unknown>;
type AggregationRow = { _id: PhoneNumberOfferPushCustomerId; orderCount?: number; lifetimeSpend?: number };

export type PhoneNumberOfferPushAudienceDataSource = {
  findActiveCustomerIds(filter: CustomerFilter): Promise<PhoneNumberOfferPushCustomerId[]>;
  findOrderCustomerIds(filter: OrderFilter): Promise<PhoneNumberOfferPushCustomerId[]>;
  aggregateActualOrders(pipeline: Record<string, unknown>[]): Promise<AggregationRow[]>;
};

/**
 * Resolve exactly the configured customer audience. Outlet scope is deliberately
 * not used here: a Specific Outlet offer must not require prior order history at
 * that outlet to receive a notification. Outlet and cart eligibility are checked
 * by the backend when the customer requests an offer preview / places an order.
 */
export const resolvePhoneNumberOfferPushAudienceCustomerIds = async (
  offer: AudienceOffer,
  dataSource: PhoneNumberOfferPushAudienceDataSource,
  now = new Date(),
): Promise<PhoneNumberOfferPushCustomerId[]> => {
  if (offer.audience === "all") {
    return dataSource.findActiveCustomerIds({ active: true });
  }
  if (offer.audience === "new_users") {
    const createdSince = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
    return dataSource.findActiveCustomerIds({ active: true, createdAt: { $gte: createdSince } });
  }
  if (offer.audience === "existing_customers") {
    const ids = await dataSource.findOrderCustomerIds(actualOrderMatch);
    return dataSource.findActiveCustomerIds({ active: true, _id: { $in: ids } });
  }
  if (offer.audience === "inactive_30d") {
    const since = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
    const recent = await dataSource.findOrderCustomerIds({ ...actualOrderMatch, createdAt: { $gte: since } });
    const previous = await dataSource.findOrderCustomerIds({ ...actualOrderMatch, createdAt: { $lt: since } });
    return dataSource.findActiveCustomerIds({ active: true, _id: { $in: previous, $nin: recent } });
  }
  if (offer.audienceSegment === "never_ordered") {
    const ordered = await dataSource.findOrderCustomerIds(actualOrderMatch);
    return dataSource.findActiveCustomerIds({ active: true, _id: { $nin: ordered } });
  }

  const rows = await dataSource.aggregateActualOrders([
    { $match: actualOrderMatch },
    { $group: { _id: "$customerId", orderCount: { $sum: 1 }, lifetimeSpend: { $sum: "$total" } } },
    { $match: offer.audienceSegment === "frequent" ? { orderCount: { $gte: 3 } } : { lifetimeSpend: { $gte: 1000 } } },
  ]);
  const ids = rows.map((row) => row._id).filter(Boolean);
  return dataSource.findActiveCustomerIds({ active: true, _id: { $in: ids } });
};
