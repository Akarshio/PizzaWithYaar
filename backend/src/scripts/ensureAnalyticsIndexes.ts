import 'dotenv/config';
import mongoose from 'mongoose';
import AnalyticsSession from '../modules/analytics/analyticsSession.model.js';
import AnalyticsEvent from '../modules/analytics/analyticsEvent.model.js';
import OrderAnalyticsAttribution from '../modules/analytics/orderAnalyticsAttribution.model.js';

const run = async (): Promise<void> => {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error('MONGODB_URI is required to create analytics indexes');

  await mongoose.connect(uri);
  try {
    // Use the indexes declared by the schemas so names/options stay identical
    // to Mongoose auto-indexing and no duplicate equivalent indexes are created.
    await Promise.all([
      AnalyticsSession.createIndexes(),
      AnalyticsEvent.createIndexes(),
      OrderAnalyticsAttribution.createIndexes(),
    ]);
    process.stdout.write('Customer analytics indexes ensured.\n');
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});
