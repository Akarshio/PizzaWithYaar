import "dotenv/config";
import mongoose from "mongoose";

import Customer from "../modules/customers/customer.model.js";
import { Order } from "../modules/orders/order.model.js";

const run = async () => {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) {
    throw new Error("MONGODB_URI is required to create Customers Analytics indexes");
  }

  await mongoose.connect(uri);
  try {
    await Promise.all([
      Customer.collection.createIndex(
        { createdAt: 1, _id: 1 },
        { name: "customers_analytics_registered_at_idx" },
      ),
      Order.collection.createIndex(
        { source: 1, customerId: 1, createdAt: -1 },
        { name: "customers_analytics_source_customer_created_idx" },
      ),
      Order.collection.createIndex(
        { source: 1, outletId: 1, customerId: 1, createdAt: -1 },
        { name: "customers_analytics_source_outlet_customer_created_idx" },
      ),
    ]);
    process.stdout.write("Customers Analytics indexes ensured.\n");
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
