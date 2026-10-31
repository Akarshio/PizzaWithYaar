import "dotenv/config";
import mongoose from "mongoose";
import { MenuItem } from "../modules/menu/menu.model.js";

const INDEX_NAME = "outlet_global_product_key_unique";
const APPLY = process.argv.includes("--apply");

const main = async () => {
  const mongoUri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!mongoUri) throw new Error("MONGODB_URI or MONGO_URI is required");
  if (process.env.PWY_ENVIRONMENT !== "staging") {
    throw new Error("Refusing to connect: set PWY_ENVIRONMENT=staging explicitly");
  }

  const parsedUri = new URL(mongoUri);
  const databaseFromUri = decodeURIComponent(parsedUri.pathname.replace(/^\//, ""));
  const stagingDatabase = process.env.PWY_STAGING_DATABASE?.trim();
  if (!stagingDatabase || stagingDatabase !== databaseFromUri) {
    throw new Error("PWY_STAGING_DATABASE must exactly match the database name in the configured staging URI");
  }
  const stagingHost = process.env.PWY_STAGING_HOST?.trim().toLowerCase();
  if (!stagingHost || stagingHost !== parsedUri.hostname.toLowerCase()) {
    throw new Error("PWY_STAGING_HOST must exactly match the hostname in the configured staging URI");
  }
  if (/prod(uction)?/i.test(`${parsedUri.hostname} ${databaseFromUri}`)) {
    throw new Error("Refusing to connect to a host/database that appears to be Production");
  }
  if (APPLY && process.env.PWY_STAGING_CONFIRM !== "YES") {
    throw new Error("Index creation requires PWY_STAGING_CONFIRM=YES in addition to --apply");
  }

  mongoose.set("autoIndex", false);
  await mongoose.connect(mongoUri, { autoIndex: false });
  try {
    const collection = MenuItem.collection;
    const collectionName = collection.collectionName;
    const indexes = await collection.indexes();
    const existing = indexes.find((index) => index.name === INDEX_NAME);
    const existingPartial = existing?.partialFilterExpression as
      | { globalProductKey?: { $type?: unknown; $gt?: unknown } }
      | undefined;
    const existingIndexCompatible = Boolean(
      existing?.unique === true &&
      existing.key?.outletId === 1 &&
      existing.key?.globalProductKey === 1 &&
      existingPartial?.globalProductKey?.$type === "string" &&
      existingPartial?.globalProductKey?.$gt === ""
    );
    const duplicateGroups = await collection.aggregate([
      { $match: { globalProductKey: { $type: "string", $gt: "" } } },
      { $addFields: { normalizedGlobalProductKey: { $toLower: { $trim: { input: "$globalProductKey" } } } } },
      { $match: { normalizedGlobalProductKey: { $ne: "" } } },
      {
        $group: {
          _id: { outletId: "$outletId", globalProductKey: "$normalizedGlobalProductKey" },
          count: { $sum: 1 },
          itemIds: { $push: "$_id" },
        },
      },
      { $match: { count: { $gt: 1 } } },
      { $sort: { "_id.outletId": 1, "_id.globalProductKey": 1 } },
    ]).toArray();

    const report = {
      mode: APPLY ? "apply" : "dry-run",
      environment: "staging",
      database: mongoose.connection.name,
      collection: collectionName,
      existingIndex: !existing ? "missing" : existingIndexCompatible ? "present-compatible" : "present-incompatible",
      proposedIndex: {
        name: INDEX_NAME,
        keys: { outletId: 1, globalProductKey: 1 },
        unique: true,
        partialFilterExpression: { globalProductKey: { $type: "string", $gt: "" } },
      },
      duplicateOutletProductKeyGroups: duplicateGroups.map((group) => ({
        outletId: String(group._id.outletId),
        globalProductKey: group._id.globalProductKey,
        count: group.count,
        itemIds: group.itemIds.map(String),
      })),
      safeToCreateIndex: duplicateGroups.length === 0 && (!existing || existingIndexCompatible),
      dataMutation: false,
    };
    console.log(JSON.stringify(report, null, 2));

    if (existing && !existingIndexCompatible) {
      throw new Error(`An index named ${INDEX_NAME} already exists with an incompatible definition; reconcile it manually before continuing`);
    }
    if (!APPLY || existing) return;
    if (duplicateGroups.length) {
      throw new Error("Index was not created because duplicate outlet/globalProductKey mappings require manual reconciliation");
    }

    await collection.createIndex(
      { outletId: 1, globalProductKey: 1 },
      {
        unique: true,
        name: INDEX_NAME,
        partialFilterExpression: { globalProductKey: { $type: "string", $gt: "" } },
      },
    );
    console.log(`Created ${INDEX_NAME}; no coupon, campaign, redemption, or usage documents were modified.`);
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
