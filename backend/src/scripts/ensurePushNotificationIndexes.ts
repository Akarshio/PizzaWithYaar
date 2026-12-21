import mongoose from "mongoose";
import { connectDB } from "../db/connection.js";
import { PushDailySchedule } from "../modules/manual-push/pushSchedule.model.js";
import { Order } from "../modules/orders/order.model.js";
import { PushScheduleRun } from "../modules/manual-push/pushScheduleRun.model.js";
import { ReviewNotificationJob } from "../modules/manual-push/reviewNotificationJob.model.js";
import { PushDispatchRecipient } from "../modules/manual-push/pushDispatchRecipient.model.js";

const main = async (): Promise<void> => {
  await connectDB();
  try {
    await Promise.all([
      PushDailySchedule.createIndexes(),
      PushScheduleRun.createIndexes(),
      ReviewNotificationJob.createIndexes(),
      PushDispatchRecipient.createIndexes(),
      Order.collection.createIndex(
        { reviewNotificationPending: 1, completedAt: 1, _id: 1 },
        {
          name: "review_notification_pending_outbox_idx",
          partialFilterExpression: { reviewNotificationPending: true },
        },
      ),
    ]);
    console.log("Push notification scheduler indexes are ready.");
  } finally {
    await mongoose.disconnect();
  }
};

main().catch(async (error) => {
  console.error("Failed to ensure push notification indexes:", error);
  await mongoose.disconnect().catch(() => undefined);
  process.exitCode = 1;
});
