import "dotenv/config";
import mongoose from "mongoose";
import { PhoneNumberOffer } from "../modules/phone-number-offers/phone-number-offer.model.js";
import { PhoneNumberOfferCustomerUsage } from "../modules/phone-number-offers/phone-number-offer-usage.model.js";
import { PhoneNumberOfferRedemption } from "../modules/phone-number-offers/phone-number-offer-redemption.model.js";

const APPLY = process.argv.includes("--apply");
const INDEXES = [
  { model: PhoneNumberOffer, collection: "phone_number_offers", name: "active_1_scope_1_outletId_1_startDate_1_endDate_1", key: { active: 1, scope: 1, outletId: 1, startDate: 1, endDate: 1 }, unique: false },
  { model: PhoneNumberOfferCustomerUsage, collection: "phone_number_offer_customer_usage", name: "phone_offer_customer_usage_unique", key: { offerId: 1, customerId: 1 }, unique: true },
  { model: PhoneNumberOfferRedemption, collection: "phone_number_offer_redemptions", name: "phone_offer_order_redemption_unique", key: { offerId: 1, orderId: 1 }, unique: true },
  { model: PhoneNumberOfferRedemption, collection: "phone_number_offer_redemptions", name: "offerId_1_customerId_1_createdAt_-1", key: { offerId: 1, customerId: 1, createdAt: -1 }, unique: false },
] as const;

const main = async () => {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error("MONGODB_URI or MONGO_URI is required");
  if (process.env.PWY_ENVIRONMENT !== "staging") throw new Error("Refusing to connect: set PWY_ENVIRONMENT=staging explicitly");
  const parsed = new URL(uri);
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!process.env.PWY_STAGING_DATABASE || process.env.PWY_STAGING_DATABASE.trim() !== database) {
    throw new Error("PWY_STAGING_DATABASE must exactly match the configured database name");
  }
  if (!process.env.PWY_STAGING_HOST || process.env.PWY_STAGING_HOST.trim().toLowerCase() !== parsed.hostname.toLowerCase()) {
    throw new Error("PWY_STAGING_HOST must exactly match the configured database hostname");
  }
  if (/prod(uction)?/i.test(`${parsed.hostname} ${database}`)) throw new Error("Refusing to connect to a host/database that appears to be Production");
  if (APPLY && process.env.PWY_STAGING_CONFIRM !== "YES") throw new Error("Index creation requires PWY_STAGING_CONFIRM=YES and --apply");

  mongoose.set("autoIndex", false);
  await mongoose.connect(uri, { autoIndex: false });
  try {
    const reports: Array<Record<string, unknown>> = [];
    for (const item of INDEXES) {
      const exists = await mongoose.connection.db!.listCollections({ name: item.collection }, { nameOnly: true }).hasNext();
      if (!exists) {
        reports.push({ collection: item.collection, index: item.name, existing: "collection-not-created", proposed: { key: item.key, unique: item.unique }, safe: true });
        if (APPLY) {
          await mongoose.connection.db!.createCollection(item.collection);
          await mongoose.connection.db!.collection(item.collection).createIndex(item.key, { name: item.name, unique: item.unique });
        }
        continue;
      }
      const collection = mongoose.connection.db!.collection(item.collection);
      const indexes = await collection.indexes();
      const existingByName = indexes.find((index) => index.name === item.name);
      const existingByKey = indexes.find((index) => JSON.stringify(index.key) === JSON.stringify(item.key));
      const existing = existingByName ?? existingByKey;
      const compatible = !existing || (existing.unique === item.unique && JSON.stringify(existing.key) === JSON.stringify(item.key));
      let duplicates: unknown[] = [];
      if (item.unique && !existing) {
        const groupKey = Object.keys(item.key).reduce<Record<string, string>>((result, key) => { result[key] = `$${key}`; return result; }, {});
        duplicates = await collection.aggregate([
          { $group: { _id: groupKey, count: { $sum: 1 }, ids: { $push: "$_id" } } },
          { $match: { count: { $gt: 1 } } },
          { $limit: 100 },
        ]).toArray();
      }
      const safe = compatible && duplicates.length === 0;
      reports.push({ collection: item.collection, index: item.name, existing: !existing ? "missing" : compatible ? "present-compatible" : "present-incompatible", existingName: existing?.name ?? null, proposed: { key: item.key, unique: item.unique }, duplicateGroups: duplicates, safe });
      if (APPLY && !existing && safe) await collection.createIndex(item.key, { name: item.name, unique: item.unique });
      if (!compatible) throw new Error(`Index ${item.name} exists with an incompatible definition`);
      if (duplicates.length) throw new Error(`Unique index ${item.name} cannot be created until duplicate groups are reconciled`);
    }
    console.log(JSON.stringify({ mode: APPLY ? "apply" : "dry-run", environment: "staging", database: mongoose.connection.name, dataMutation: false, reports }, null, 2));
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
