import "dotenv/config";

import mongoose from "mongoose";

import { Order } from "./order.model.js";


const MAIN_OUTLET_ID =
  "6a88912da37125be9f9c5417";


const run = async () => {
  try {
    const mongoUri =
      process.env.MONGODB_URI;

    if (!mongoUri) {
      throw new Error(
        "MONGODB_URI is not configured"
      );
    }

    if (
      !mongoUri.includes(
        "pizza-with-yaar-staging"
      )
    ) {
      throw new Error(
        "SAFETY STOP: This migration only runs against pizza-with-yaar-staging"
      );
    }

    console.log(
      "Connecting to STAGING database..."
    );

    await mongoose.connect(
      mongoUri
    );

    console.log(
      "MongoDB connected."
    );

    const result =
      await Order.updateMany(
        {
          outletId: {
            $exists: false,
          },
        },
        {
          $set: {
            outletId:
              MAIN_OUTLET_ID,
          },
        }
      );

    console.log(
      `Orders assigned to MAIN outlet: ${
        result.modifiedCount ?? 0
      }`
    );

    const verify =
      await Order.find({
        outletId:
          MAIN_OUTLET_ID,
      })
        .select({
          orderId: 1,
          outletId: 1,
          orderStatus: 1,
          paymentStatus: 1,
        })
        .sort({
          createdAt: -1,
        })
        .limit(20)
        .lean();

    console.log(
      "\nRecent MAIN outlet orders:"
    );

    console.log(
      JSON.stringify(
        verify,
        null,
        2
      )
    );

    console.log(
      "\nSTAGING ORDER MIGRATION SUCCESSFUL."
    );
  } catch (error) {
    console.error(
      "\nSTAGING ORDER MIGRATION FAILED:"
    );

    console.error(
      error
    );

    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();