import "dotenv/config";
import mongoose from "mongoose";

const APPLY = process.argv.includes("--apply");
const OFFER_COLLECTION = "phone_number_offers";
const DEVICE_USAGE_COLLECTION = "phone_number_offer_device_usage";
const DEVICE_INDEX_NAME = "phone_offer_device_usage_unique";
const DEVICE_INDEX_KEY = { offerId: 1, deviceIdentityHash: 1 } as const;
const ORDER_INDEX_NAME = "phone_offer_device_usage_order";
const ORDER_INDEX_KEY = { offerId: 1, orderId: 1 } as const;

const main = async () => {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error("MONGODB_URI or MONGO_URI is required");
  if (process.env.PWY_ENVIRONMENT !== "staging") {
    throw new Error("Refusing to connect: set PWY_ENVIRONMENT=staging explicitly");
  }

  const parsed = new URL(uri);
  const databaseName = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!databaseName) throw new Error("MongoDB URI must include an explicit database name");
  if (process.env.PWY_STAGING_DATABASE?.trim() !== databaseName) {
    throw new Error("PWY_STAGING_DATABASE must exactly match the configured database name");
  }
  if (process.env.PWY_STAGING_HOST?.trim().toLowerCase() !== parsed.hostname.toLowerCase()) {
    throw new Error("PWY_STAGING_HOST must exactly match the configured database hostname");
  }
  if (/prod(uction)?/i.test(`${parsed.hostname} ${databaseName}`)) {
    throw new Error("Refusing to connect to a host/database that appears to be Production");
  }
  if (APPLY && process.env.PWY_STAGING_CONFIRM !== "YES") {
    throw new Error("Mutation requires PWY_STAGING_CONFIRM=YES and --apply");
  }

  mongoose.set("autoIndex", false);
  await mongoose.connect(uri, { autoIndex: false });
  try {
    const db = mongoose.connection.db;
    if (!db) throw new Error("MongoDB database connection is unavailable");

    const offers = db.collection(OFFER_COLLECTION);
    const missingRestrictionCount = await offers.countDocuments({
      $or: [
        { deviceRedemptionRestriction: { $exists: false } },
        { deviceRedemptionRestriction: null },
      ],
    });

    const usageCollectionExists = await db
      .listCollections({ name: DEVICE_USAGE_COLLECTION }, { nameOnly: true })
      .hasNext();

    let indexState: "collection-not-created" | "missing" | "present-compatible" | "present-incompatible" =
      usageCollectionExists ? "missing" : "collection-not-created";
    let orderIndexState: "collection-not-created" | "missing" | "present-compatible" | "present-incompatible" =
      usageCollectionExists ? "missing" : "collection-not-created";
    let duplicateGroups: Array<Record<string, unknown>> = [];

    if (usageCollectionExists) {
      const usage = db.collection(DEVICE_USAGE_COLLECTION);
      const indexes = await usage.indexes();
      const existing =
        indexes.find((index) => index.name === DEVICE_INDEX_NAME) ??
        indexes.find((index) => JSON.stringify(index.key) === JSON.stringify(DEVICE_INDEX_KEY));
      if (existing) {
        indexState = existing.unique === true &&
          JSON.stringify(existing.key) === JSON.stringify(DEVICE_INDEX_KEY)
          ? "present-compatible"
          : "present-incompatible";
      } else {
        duplicateGroups = await usage.aggregate([
          {
            $group: {
              _id: { offerId: "$offerId", deviceIdentityHash: "$deviceIdentityHash" },
              count: { $sum: 1 },
              ids: { $push: "$_id" },
            },
          },
          { $match: { count: { $gt: 1 } } },
          { $limit: 100 },
        ]).toArray();
      }
      const existingOrderIndex =
        indexes.find((index) => index.name === ORDER_INDEX_NAME) ??
        indexes.find((index) => JSON.stringify(index.key) === JSON.stringify(ORDER_INDEX_KEY));
      if (existingOrderIndex) {
        orderIndexState = JSON.stringify(existingOrderIndex.key) === JSON.stringify(ORDER_INDEX_KEY)
          ? "present-compatible"
          : "present-incompatible";
      }
    }

    const safe = indexState !== "present-incompatible" &&
      orderIndexState !== "present-incompatible" &&
      duplicateGroups.length === 0;
    const report = {
      mode: APPLY ? "apply" : "dry-run",
      environment: "staging",
      database: mongoose.connection.name,
      offersMissingRestrictionField: missingRestrictionCount,
      existingOffersDefault: false,
      deviceUsageCollection: usageCollectionExists ? "present" : "will-be-created",
      uniqueIndex: {
        name: DEVICE_INDEX_NAME,
        key: DEVICE_INDEX_KEY,
        state: indexState,
        duplicateGroups,
      },
      orderLookupIndex: {
        name: ORDER_INDEX_NAME,
        key: ORDER_INDEX_KEY,
        state: orderIndexState,
      },
      safeToApply: safe,
    };

    console.log(JSON.stringify(report, null, 2));
    if (!safe) throw new Error("Migration is unsafe: resolve index incompatibility or duplicate device usage rows first");
    if (!APPLY) return;

    if (missingRestrictionCount > 0) {
      await offers.updateMany(
        {
          $or: [
            { deviceRedemptionRestriction: { $exists: false } },
            { deviceRedemptionRestriction: null },
          ],
        },
        { $set: { deviceRedemptionRestriction: false } },
      );
    }

    if (!usageCollectionExists) {
      await db.createCollection(DEVICE_USAGE_COLLECTION);
    }
    if (indexState !== "present-compatible") {
      await db.collection(DEVICE_USAGE_COLLECTION).createIndex(
        DEVICE_INDEX_KEY,
        { unique: true, name: DEVICE_INDEX_NAME },
      );
    }
    if (orderIndexState !== "present-compatible") {
      await db.collection(DEVICE_USAGE_COLLECTION).createIndex(
        ORDER_INDEX_KEY,
        { name: ORDER_INDEX_NAME },
      );
    }
    console.log("Phone Number Offer device restriction migration applied successfully.");
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
