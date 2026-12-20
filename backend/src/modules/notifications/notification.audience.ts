import mongoose from "mongoose";
import Customer from "../customers/customer.model.js";
import { CustomerDevice } from "../customers/customerDevice.model.js";
import { Order } from "../orders/order.model.js";
import { MenuItem } from "../menu/menu.model.js";

export type NotificationAudienceInput = {
  type: string;
  minOrders?: number;
  lifetimeSpend?: number;
  lapsedDays?: number;
  platform?: "android" | "ios";
  city?: string;
  state?: string;
  pincode?: string;
  couponUsed?: string;
  productOrCategory?: string;
  fulfillmentType?: string;
};

export type NotificationRecipient = {
  customerId: string;
  token: string;
  platform: "android" | "ios";
  /** Populated only when one selected outlet can be established from actual orders. */
  outletId?: string;
};

type OrderLocation = { city?: string; state?: string; pincode?: string };
type OrderSummary = {
  _id: mongoose.Types.ObjectId;
  count: number;
  spend: number;
  lastOrderAt: Date;
  outletIds: mongoose.Types.ObjectId[];
  coupons: string[];
  products: string[];
  fulfillmentTypes: string[];
  locations: OrderLocation[];
};

/**
 * Notification targeting follows the existing Customer App purchase rule:
 * non-UPI/COD orders count and UPI orders count only after payment succeeds.
 * Unlike historical customer analytics, a currently cancelled order is not
 * considered a qualifying notification purchase, as required by campaign policy.
 */
export const notificationQualifyingOrderMatch: Record<string, unknown> = {
  source: "customer_app",
  customerId: { $ne: null },
  orderStatus: { $ne: "cancelled" },
  $or: [
    { paymentMethod: { $ne: "upi" } },
    { paymentMethod: "upi", paymentStatus: "paid" },
  ],
};

const allowedAudienceTypes = new Set([
  "existing_customers",
  "first_time_buyers",
  "repeat_customers",
  "frequent_customers",
  "high_value_customers",
  "lapsed_customers",
]);

const includesInsensitive = (values: unknown[], expected: string): boolean =>
  values.some(value => String(value ?? "").toLowerCase() === expected.toLowerCase());

const normalize = (value: unknown): string => String(value ?? "").trim().toLowerCase();

/**
 * Resolve once for preview and dispatch. Every customer must have at least one
 * qualifying Customer App order at one of the explicitly selected outlets.
 * All Outlets is a scope label only; it never widens the audience beyond the
 * qualifying orders in the selected outlet IDs.
 */
export const resolveNotificationAudience = async (
  audience: NotificationAudienceInput,
  outletIds: string[],
  _options: { allOutlets?: boolean } = {},
): Promise<{
  recipients: NotificationRecipient[];
  audienceSize: number;
  activeDeviceCount: number;
  uniqueRecipientCount: number;
  excludedCustomerCount: number;
  excludedDeviceCount: number;
  deviceCount: number;
}> => {
  const type = String(audience?.type ?? "");
  if (!allowedAudienceTypes.has(type)) {
    throw new Error("Unsupported notification audience. Select an outlet-order customer segment.");
  }

  const selectedOutletIds = [...new Set((outletIds ?? []).map(String).filter(Boolean))];
  if (!selectedOutletIds.length || selectedOutletIds.some(id => !mongoose.Types.ObjectId.isValid(id))) {
    throw new Error("Select at least one valid outlet for notification audience resolution");
  }
  if (audience.platform === "ios") {
    throw new Error("iOS audience targeting is unavailable because current customer device registration does not reliably record iOS platform identity");
  }

  const selectedOutletObjectIds = selectedOutletIds.map(id => new mongoose.Types.ObjectId(id));
  const orderMatch = {
    ...notificationQualifyingOrderMatch,
    outletId: { $in: selectedOutletObjectIds },
  };

  // Aggregate only qualifying orders from selected outlets. This is the
  // customer eligibility base for every supported audience segment.
  const summaries = await Order.aggregate<OrderSummary>([
    { $match: orderMatch },
    {
      $lookup: {
        from: MenuItem.collection.name,
        localField: "items.itemId",
        foreignField: "_id",
        as: "currentMenuItems",
      },
    },
    {
      $addFields: {
        notificationProducts: {
          $setUnion: [
            { $ifNull: ["$items.name", []] },
            { $map: { input: "$currentMenuItems", as: "menuItem", in: "$$menuItem.category" } },
          ],
        },
      },
    },
    {
      $group: {
        _id: "$customerId",
        count: { $sum: 1 },
        spend: { $sum: { $ifNull: ["$total", 0] } },
        lastOrderAt: { $max: "$createdAt" },
        outletIds: { $addToSet: "$outletId" },
        coupons: { $addToSet: "$coupon.code" },
        products: { $addToSet: "$notificationProducts" },
        fulfillmentTypes: { $addToSet: "$fulfillmentType" },
        locations: {
          $addToSet: {
            city: "$deliveryAddress.city",
            state: "$deliveryAddress.state",
            pincode: "$deliveryAddress.pincode",
          },
        },
      },
    },
  ]);

  if (!summaries.length) {
    return {
      recipients: [], audienceSize: 0, activeDeviceCount: 0,
      uniqueRecipientCount: 0, excludedCustomerCount: 0,
      excludedDeviceCount: 0, deviceCount: 0,
    };
  }

  const summaryByCustomer = new Map(summaries.map(item => [String(item._id), item]));
  const orderCustomerIds = summaries.map(item => item._id);
  const customers = await Customer.find({ active: true, _id: { $in: orderCustomerIds } })
    .select("_id")
    .lean();
  const activeCustomerIds = customers.map(customer => customer._id);
  const devices = await CustomerDevice.find({
    customerId: { $in: activeCustomerIds },
    active: true,
    token: { $exists: true, $ne: "" },
  }).select("customerId token platform").lean();

  const devicesByCustomer = new Map<string, typeof devices>();
  for (const device of devices) {
    const key = String(device.customerId);
    const rows = devicesByCustomer.get(key) ?? [];
    rows.push(device);
    devicesByCustomer.set(key, rows);
  }

  const now = new Date();
  const selectedCustomers = customers.filter(customer => {
    const customerId = String(customer._id);
    const summary = summaryByCustomer.get(customerId);
    if (!summary || summary.count < 1) return false;

    switch (type) {
      case "existing_customers":
        break;
      case "first_time_buyers":
        if (summary.count !== 1) return false;
        break;
      case "repeat_customers":
        if (summary.count < 2) return false;
        break;
      case "frequent_customers": {
        const configuredMinimum = Number(audience.minOrders);
        const minimum = Number.isFinite(configuredMinimum) && configuredMinimum >= 2 ? configuredMinimum : 5;
        if (summary.count < minimum) return false;
        break;
      }
      case "high_value_customers": {
        const configuredThreshold = Number(audience.lifetimeSpend);
        const threshold = Number.isFinite(configuredThreshold) && configuredThreshold >= 0 ? configuredThreshold : 1000;
        if (summary.spend < threshold) return false;
        break;
      }
      case "lapsed_customers": {
        const days = [30, 60, 90].includes(Number(audience.lapsedDays)) ? Number(audience.lapsedDays) : 30;
        if (summary.lastOrderAt > new Date(now.getTime() - days * 86400000)) return false;
        break;
      }
      default:
        // Defensive even though allowedAudienceTypes was checked above.
        throw new Error("Unsupported notification audience type");
    }

    if (audience.platform) {
      const customerDevices = devicesByCustomer.get(customerId) ?? [];
      if (!customerDevices.some(device => device.platform === audience.platform)) return false;
    }

    const locations = summary.locations ?? [];
    if (audience.city || audience.state || audience.pincode) {
      const locationMatch = locations.some(location =>
        (!audience.city || normalize(location.city) === normalize(audience.city)) &&
        (!audience.state || normalize(location.state) === normalize(audience.state)) &&
        (!audience.pincode || String(location.pincode ?? "") === String(audience.pincode)),
      );
      if (!locationMatch) return false;
    }
    if (audience.couponUsed && !includesInsensitive(summary.coupons ?? [], audience.couponUsed)) return false;
    if (audience.productOrCategory && !includesInsensitive((summary.products ?? []).flat(), audience.productOrCategory)) return false;
    if (audience.fulfillmentType && !includesInsensitive(summary.fulfillmentTypes ?? [], audience.fulfillmentType)) return false;

    return true;
  });

  const recipientMap = new Map<string, NotificationRecipient>();
  let activeDeviceCount = 0;
  for (const customer of selectedCustomers) {
    const customerId = String(customer._id);
    const customerDevices = devicesByCustomer.get(customerId) ?? [];
    const eligibleDevices = audience.platform
      ? customerDevices.filter(device => device.platform === audience.platform)
      : customerDevices;
    activeDeviceCount += eligibleDevices.length;

    const orderOutletIds = (summaryByCustomer.get(customerId)?.outletIds ?? [])
      .map(id => String(id)).filter(id => selectedOutletIds.includes(id));
    const attributedOutletId = orderOutletIds.length === 1 ? orderOutletIds[0] : undefined;

    for (const device of eligibleDevices) {
      const token = String(device.token ?? "").trim();
      if (!token || recipientMap.has(token)) continue;
      recipientMap.set(token, {
        customerId,
        token,
        platform: device.platform === "ios" ? "ios" : "android",
        ...(attributedOutletId ? { outletId: attributedOutletId } : {}),
      });
    }
  }

  return {
    recipients: [...recipientMap.values()],
    audienceSize: selectedCustomers.length,
    activeDeviceCount,
    uniqueRecipientCount: recipientMap.size,
    excludedCustomerCount: Math.max(0, customers.length - selectedCustomers.length),
    excludedDeviceCount: Math.max(0, devices.length - activeDeviceCount),
    deviceCount: recipientMap.size,
  };
};

export const getRecipientsForCustomer = async (customerId: string) => {
  const devices = await CustomerDevice.find({ customerId, active: true, token: { $exists: true, $ne: "" } })
    .select("customerId token platform")
    .lean();
  const unique = new Map<string, NotificationRecipient>();
  for (const item of devices) {
    const token = String(item.token ?? "").trim();
    if (token && !unique.has(token)) unique.set(token, { customerId: String(item.customerId), token, platform: item.platform === "ios" ? "ios" : "android" });
  }
  return [...unique.values()];
};
