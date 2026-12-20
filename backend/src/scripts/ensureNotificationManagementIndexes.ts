import "dotenv/config";
import mongoose from "mongoose";
import { NotificationCampaign } from "../modules/notifications/notificationCampaign.model.js";
import { NotificationAutomation, NotificationAutomationRun } from "../modules/notifications/notificationAutomation.model.js";
import { NotificationReviewSettings, NotificationReviewReminder } from "../modules/notifications/notificationReview.model.js";
import { NotificationDelivery } from "../modules/notifications/notificationDelivery.model.js";
import { NotificationHistory } from "../modules/notifications/notificationHistory.model.js";

const run = async (): Promise<void> => {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error("MONGODB_URI is required to ensure notification management indexes");
  await mongoose.connect(uri, { autoIndex: false });
  try {
    await Promise.all([
      NotificationCampaign.createIndexes(),
      NotificationAutomation.createIndexes(),
      NotificationAutomationRun.createIndexes(),
      NotificationReviewSettings.createIndexes(),
      NotificationReviewReminder.createIndexes(),
      NotificationDelivery.createIndexes(),
      NotificationHistory.createIndexes(),
    ]);
    process.stdout.write("Notification management indexes ensured.\n");
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});
