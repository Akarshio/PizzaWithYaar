import "dotenv/config";
import mongoose from "mongoose";

import { Order } from "../modules/orders/order.model.js";
import { Payment } from "../modules/payments/payment.model.js";

const run = async () => {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error("MONGODB_URI is required to create My Feed indexes");
  }

  await mongoose.connect(uri);
  try {
    await Promise.all([
      Order.collection.createIndex(
        { createdAt: -1 },
        { name: "my_feed_created_at_idx" },
      ),
      Order.collection.createIndex(
        { outletId: 1, createdAt: -1 },
        { name: "my_feed_outlet_created_at_idx" },
      ),
      Payment.collection.createIndex(
        { status: 1, paidAt: -1 },
        { name: "my_feed_status_paid_at_idx" },
      ),
      Payment.collection.createIndex(
        { status: 1, outletId: 1, paidAt: -1 },
        { name: "my_feed_status_outlet_paid_at_idx" },
      ),
    ]);
    process.stdout.write("My Feed reporting indexes ensured.\n");
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error: unknown) => {
  process.stderr.write(
    `${error instanceof Error ? error.stack ?? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
