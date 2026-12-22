import dotenv from "dotenv";
import { connectDB } from "../db/connection.js";
import { Order } from "../modules/orders/order.model.js";

dotenv.config();

const run = async () => {
  await connectDB();
  const [completedMissing, cancelledMissing] = await Promise.all([
    Order.countDocuments({ orderStatus: "completed", completedAt: null }),
    Order.countDocuments({ orderStatus: "cancelled", cancelledAt: null }),
  ]);
  process.stdout.write(`${JSON.stringify({
    note: "Read-only counts. No records were modified or backfilled.",
    completedOrdersMissingCompletedAt: completedMissing,
    cancelledOrdersMissingCancelledAt: cancelledMissing,
  }, null, 2)}\n`);
  process.exit(0);
};

void run().catch((error) => {
  console.error("Legacy order timestamp audit failed:", error);
  process.exit(1);
});
