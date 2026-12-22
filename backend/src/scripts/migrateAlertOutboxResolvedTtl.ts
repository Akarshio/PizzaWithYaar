import "dotenv/config";
import mongoose from "mongoose";
import { AlertOutbox } from "../modules/order-alerts/alertOutbox.model.js";
import { Order } from "../modules/orders/order.model.js";

const RETENTION_MS = 14 * 24 * 60 * 60 * 1000;
const BATCH_SIZE = 500;
const CURRENT_RESOLVED_TTL_INDEX = "alert_outbox_resolved_ttl_idx";
const LEGACY_TTL_INDEX = "alert_outbox_ttl_idx";

type OwnerReminderRow = {
  _id: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  resolvedExpireAt?: Date | null;
};

const isTerminalOrder = (order: any): boolean => {
  if (!order) return false;
  const acceptedBy = order.acceptedBy == null ? "" : String(order.acceptedBy).trim();
  return Boolean(order.acceptedAt) || acceptedBy.length > 0 ||
    order.orderStatus === "cancelled" || Boolean(order.cancelledAt);
};

const isTargetTtlIndex = (index: any): boolean => {
  const keyFields = Object.keys(index.key ?? {});
  const targetsRetentionField = keyFields.includes("resolvedExpireAt") || keyFields.includes("expireAt");
  return index.name === CURRENT_RESOLVED_TTL_INDEX || index.name === LEGACY_TTL_INDEX ||
    (index.expireAfterSeconds !== undefined && targetsRetentionField);
};

const run = async (): Promise<void> => {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error("MONGODB_URI is required to migrate AlertOutbox retention");

  // Index management is controlled explicitly below. Prevent Mongoose autoIndex
  // from recreating the resolved TTL index before unresolved owner rows are fixed.
  await mongoose.connect(uri, { autoIndex: false });
  try {
    const collection = AlertOutbox.collection;

    // CRITICAL ORDER: disable every known/actual TTL index before touching data.
    // The currently delivered model uses alert_outbox_resolved_ttl_idx, while
    // older installations may still have alert_outbox_ttl_idx on expireAt.
    const initialIndexes = await collection.indexes();
    const ttlIndexesToDrop = initialIndexes.filter(isTargetTtlIndex);
    for (const index of ttlIndexesToDrop) {
      if (!index.name || index.name === "_id_") continue;
      await collection.dropIndex(index.name);
      process.stdout.write(`Dropped AlertOutbox TTL index: ${index.name}\n`);
    }

    const indexesAfterDrop = await collection.indexes();
    const remainingTargetTtlIndexes = indexesAfterDrop.filter(isTargetTtlIndex);
    if (remainingTargetTtlIndexes.length) {
      throw new Error(`Target AlertOutbox TTL indexes remain active: ${remainingTargetTtlIndexes.map((index) => index.name).join(", ")}`);
    }

    const resolvedExpiry = new Date(Date.now() + RETENTION_MS);

    // Classify every owner reminder in bounded batches using its real Order.
    // Missing related Orders are treated as unresolved (no expiry) conservatively.
    const ownerCursor = collection.find(
      { event: "REMINDER_OWNER" },
      { projection: { _id: 1, orderId: 1, resolvedExpireAt: 1 } },
    ).batchSize(BATCH_SIZE);
    let ownerBatch: OwnerReminderRow[] = [];

    const migrateOwnerBatch = async (): Promise<void> => {
      if (!ownerBatch.length) return;
      const batch = ownerBatch;
      ownerBatch = [];
      const relatedOrders = await Order.find({
        _id: { $in: batch.map((row) => row.orderId) },
      }).select("_id orderStatus acceptedBy acceptedAt cancelledAt").lean();
      const ordersById = new Map(relatedOrders.map((order: any) => [String(order._id), order]));
      const operations = batch.map((row) => {
        const terminal = isTerminalOrder(ordersById.get(String(row.orderId)));
        return terminal
          ? {
            updateOne: {
              filter: { _id: row._id, event: "REMINDER_OWNER" },
              update: { $set: { resolvedExpireAt: resolvedExpiry } },
            },
          }
          : {
            updateOne: {
              filter: { _id: row._id, event: "REMINDER_OWNER" },
              update: { $unset: { resolvedExpireAt: "" } },
            },
          };
      });
      if (operations.length) await collection.bulkWrite(operations, { ordered: false });
    };

    try {
      for await (const row of ownerCursor) {
        ownerBatch.push(row as OwnerReminderRow);
        if (ownerBatch.length >= BATCH_SIZE) await migrateOwnerBatch();
      }
      await migrateOwnerBatch();
    } finally {
      await ownerCursor.close().catch(() => undefined);
    }

    // Other event types may use normal resolved retention. Owner rows have
    // already been classified independently from their related Order state.
    await collection.updateMany(
      { event: { $ne: "REMINDER_OWNER" }, status: { $in: ["SENT", "SKIPPED"] }, resolvedExpireAt: null },
      { $set: { resolvedExpireAt: resolvedExpiry } },
    );
    await collection.updateMany(
      {
        event: { $ne: "REMINDER_OWNER" },
        status: "PARTIAL",
        deviceResults: { $not: { $elemMatch: { status: "RETRYABLE_FAILURE" } } },
        resolvedExpireAt: null,
      },
      { $set: { resolvedExpireAt: resolvedExpiry } },
    );
    await collection.updateMany(
      { event: { $ne: "REMINDER_OWNER" }, status: { $nin: ["SENT", "SKIPPED", "PARTIAL"] } },
      { $unset: { resolvedExpireAt: "" } },
    );
    await collection.updateMany(
      {
        event: { $ne: "REMINDER_OWNER" },
        status: "PARTIAL",
        deviceResults: { $elemMatch: { status: "RETRYABLE_FAILURE" } },
      },
      { $unset: { resolvedExpireAt: "" } },
    );

    // Old pre-migration expireAt values are inert now that their TTL index has
    // been dropped. Remove them only after the bounded classification pass.
    await collection.updateMany({}, { $unset: { expireAt: "" } });

    // Reconcile owner rows once more immediately before enabling TTL. This
    // second pass also catches terminal transitions committed during the first
    // bounded scan. It remains bounded in memory and never assigns TTL to an
    // order whose related record is missing or still unaccepted.
    const verifyCursor = collection.find(
      { event: "REMINDER_OWNER" },
      { projection: { _id: 1, orderId: 1, resolvedExpireAt: 1 } },
    ).batchSize(BATCH_SIZE);
    let verifyBatch: OwnerReminderRow[] = [];
    const reconcileVerifyBatch = async (): Promise<void> => {
      if (!verifyBatch.length) return;
      const batch = verifyBatch;
      verifyBatch = [];
      const relatedOrders = await Order.find({
        _id: { $in: batch.map((row) => row.orderId) },
      }).select("_id orderStatus acceptedBy acceptedAt cancelledAt").lean();
      const ordersById = new Map(relatedOrders.map((order: any) => [String(order._id), order]));
      const operations = batch.map((row) => isTerminalOrder(ordersById.get(String(row.orderId)))
        ? {
          updateOne: {
            filter: { _id: row._id, event: "REMINDER_OWNER" },
            update: { $set: { resolvedExpireAt: resolvedExpiry } },
          },
        }
        : {
          updateOne: {
            filter: { _id: row._id, event: "REMINDER_OWNER" },
            update: { $unset: { resolvedExpireAt: "" } },
          },
        });
      if (operations.length) await collection.bulkWrite(operations, { ordered: false });
    };

    try {
      for await (const row of verifyCursor) {
        verifyBatch.push(row as OwnerReminderRow);
        if (verifyBatch.length >= BATCH_SIZE) await reconcileVerifyBatch();
      }
      await reconcileVerifyBatch();
    } finally {
      await verifyCursor.close().catch(() => undefined);
    }

    // Final bounded join-style verification: any owner record with an expiry
    // must reference an accepted/cancelled Order. Missing Orders fail closed.
    const expiryCursor = collection.find(
      { event: "REMINDER_OWNER", resolvedExpireAt: { $type: "date" } },
      { projection: { _id: 1, orderId: 1 } },
    ).batchSize(BATCH_SIZE);
    let expiryBatch: OwnerReminderRow[] = [];
    let unresolvedOwnerExpiryCount = 0;
    const verifyExpiryBatch = async (): Promise<void> => {
      if (!expiryBatch.length) return;
      const batch = expiryBatch;
      expiryBatch = [];
      const relatedOrders = await Order.find({
        _id: { $in: batch.map((row) => row.orderId) },
      }).select("_id orderStatus acceptedBy acceptedAt cancelledAt").lean();
      const ordersById = new Map(relatedOrders.map((order: any) => [String(order._id), order]));
      unresolvedOwnerExpiryCount += batch.filter((row) => !isTerminalOrder(ordersById.get(String(row.orderId)))).length;
    };
    try {
      for await (const row of expiryCursor) {
        expiryBatch.push(row as OwnerReminderRow);
        if (expiryBatch.length >= BATCH_SIZE) await verifyExpiryBatch();
      }
      await verifyExpiryBatch();
    } finally {
      await expiryCursor.close().catch(() => undefined);
    }
    if (unresolvedOwnerExpiryCount !== 0) {
      throw new Error(`Unresolved REMINDER_OWNER rows still have resolvedExpireAt: ${unresolvedOwnerExpiryCount}. Refusing to recreate the TTL index.`);
    }

    // Only recreate TTL after the complete bounded Order-state verification
    // proves that no unaccepted/missing Order has an expiry timestamp.
    await collection.createIndex(
      { resolvedExpireAt: 1 },
      { expireAfterSeconds: 0, name: CURRENT_RESOLVED_TTL_INDEX },
    );

    const finalIndexes = await collection.indexes();
    const finalTtlIndexes = finalIndexes.filter(isTargetTtlIndex);
    const expectedIndex = finalTtlIndexes.find((index) =>
      index.name === CURRENT_RESOLVED_TTL_INDEX &&
      index.expireAfterSeconds === 0 &&
      Object.keys(index.key ?? {}).length === 1 &&
      Object.keys(index.key ?? {})[0] === "resolvedExpireAt",
    );
    if (!expectedIndex || finalTtlIndexes.length !== 1) {
      throw new Error(`Final AlertOutbox TTL index verification failed: ${finalTtlIndexes.map((index) => index.name).join(", ")}`);
    }

    process.stdout.write(
      `AlertOutbox retention migration complete. Dropped TTL indexes: ${ttlIndexesToDrop.map((index) => index.name).join(", ") || "none"}. Final TTL index: ${expectedIndex.name} { resolvedExpireAt: 1 }, expireAfterSeconds=${expectedIndex.expireAfterSeconds}. Unresolved REMINDER_OWNER rows with expiry: ${unresolvedOwnerExpiryCount}. Retention: 14 days after the related Order is accepted/cancelled.\n`,
    );
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});
