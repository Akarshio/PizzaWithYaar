import mongoose from "mongoose";
import { getFirebaseMessaging } from "../../config/firebaseAdmin.js";
import Customer from "../customers/customer.model.js";
import { CustomerDevice } from "../customers/customerDevice.model.js";
import { Order } from "../orders/order.model.js";
import type { IPhoneNumberOffer } from "./phone-number-offer.model.js";
import { resolvePhoneNumberOfferPushAudienceCustomerIds } from "./phone-number-offer.push-audience.js";

const chunk = <T>(items: T[], size: number): T[][] => {
  const result: T[][] = [];
  for (let index = 0; index < items.length; index += size) result.push(items.slice(index, index + size));
  return result;
};

const pushAudienceDataSource = {
  findActiveCustomerIds: async (filter: Record<string, unknown>) =>
    await Customer.find(filter).distinct("_id") as mongoose.Types.ObjectId[],
  findOrderCustomerIds: async (filter: Record<string, unknown>) =>
    await Order.distinct("customerId", filter) as mongoose.Types.ObjectId[],
  aggregateActualOrders: async (pipeline: any[]) =>
    await Order.aggregate(pipeline),
};

export const resolveOfferAudienceCustomerIds = (offer: IPhoneNumberOffer) =>
  resolvePhoneNumberOfferPushAudienceCustomerIds(offer, pushAudienceDataSource);

export const sendPhoneNumberOfferPush = async (offer: IPhoneNumberOffer) => {
  const title = String(offer.pushNotificationTitle ?? "").trim();
  const body = String(offer.pushNotificationBody ?? "").trim();
  if (!title || !body) throw new Error("Configure the Push Notification title and message before sending");

  // The audience resolver accepts string IDs in unit tests, while MongoDB
  // returns ObjectIds in production. Normalize at this persistence boundary
  // so Mongoose receives the exact ObjectId[] type required by `$in`.
  const customerIds = (await resolveOfferAudienceCustomerIds(offer)).map(
    (customerId) => new mongoose.Types.ObjectId(customerId.toString()),
  );
  const devices = customerIds.length
    ? await CustomerDevice.find({ customerId: { $in: customerIds }, active: true }).select({ token: 1 }).lean()
    : [];
  const tokens = Array.from(new Set(devices.map((device) => String(device.token ?? "").trim()).filter(Boolean)));
  if (!tokens.length) return { targeted: 0, sent: 0, failed: 0, deactivated: 0, targetedCustomers: customerIds.length };

  const messaging = getFirebaseMessaging();
  let sent = 0;
  let failed = 0;
  const invalidTokens: string[] = [];
  for (const tokenChunk of chunk(tokens, 500)) {
    const response = await messaging.sendEachForMulticast({
      tokens: tokenChunk,
      notification: { title, body },
      data: {
        type: "PHONE_NUMBER_OFFER",
        offerId: offer._id.toString(),
        scope: offer.scope,
        ...(offer.outletId ? { outletId: offer.outletId.toString() } : {}),
      },
    });
    sent += response.successCount;
    failed += response.failureCount;
    response.responses.forEach((item, index) => {
      const code = item.error?.code;
      if (code === "messaging/registration-token-not-registered" || code === "messaging/invalid-registration-token") {
        invalidTokens.push(tokenChunk[index]!);
      }
    });
  }
  let deactivated = 0;
  if (invalidTokens.length) {
    const result = await CustomerDevice.updateMany({ token: { $in: invalidTokens } }, { $set: { active: false, lastSeenAt: new Date() } });
    deactivated = result.modifiedCount;
  }
  return { targeted: tokens.length, sent, failed, deactivated, targetedCustomers: customerIds.length };
};
