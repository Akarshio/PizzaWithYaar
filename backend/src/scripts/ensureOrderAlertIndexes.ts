import 'dotenv/config';
import mongoose from 'mongoose';
import { Order } from '../modules/orders/order.model.js';
import { AlertOutbox } from '../modules/order-alerts/alertOutbox.model.js';
import { RestaurantDevice } from '../modules/devices/device.model.js';

const run = async (): Promise<void> => {
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error('MONGODB_URI is required to create order alert indexes');

  await mongoose.connect(uri);
  try {
    // createIndexes adds declared indexes and never drops existing production indexes.
    await Promise.all([
      Order.createIndexes(),
      AlertOutbox.createIndexes(),
      RestaurantDevice.createIndexes(),
    ]);
    process.stdout.write('Order live/history, AlertOutbox, and RestaurantDevice indexes ensured. No data backfill was performed.\n');
  } finally {
    await mongoose.disconnect();
  }
};

run().catch((error: unknown) => {
  process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
  process.exitCode = 1;
});
