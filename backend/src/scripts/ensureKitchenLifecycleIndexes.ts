import 'dotenv/config';
import mongoose from 'mongoose';
import {KitchenOrderLifecycle} from '../modules/analytics/kitchenOrderLifecycle.model.js';
import {KitchenOrderStatusHistory} from '../modules/analytics/kitchenOrderStatusHistory.model.js';

const run = async (): Promise<void> => {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error('MONGODB_URI is required to create Kitchen lifecycle indexes');

  await mongoose.connect(uri);
  try {
    await Promise.all([
      KitchenOrderLifecycle.createIndexes(),
      KitchenOrderStatusHistory.createIndexes(),
    ]);
    process.stdout.write('Kitchen lifecycle and status-history indexes ensured.\n');
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});
