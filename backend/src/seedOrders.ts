import "dotenv/config";

import mongoose from "mongoose";

import {
  createOrder,
} from "./modules/orders/order.service.js";


// ============================================================
// SEED OUTLET
// ============================================================

const MAIN_OUTLET_ID =
  process.env.SEED_OUTLET_ID ||
  "6a88912da37125be9f9c5417";


// ============================================================
// SEED ORDER
// ============================================================

const run = async () => {
  try {
    if (!process.env.MONGODB_URI) {
      throw new Error(
        "MONGODB_URI is not configured"
      );
    }

    if (!MAIN_OUTLET_ID) {
      throw new Error(
        "SEED_OUTLET_ID is not configured"
      );
    }

    console.log(
      `Using outletId: ${MAIN_OUTLET_ID}`
    );

    await mongoose.connect(
      process.env.MONGODB_URI
    );

    console.log(
      "MongoDB connected"
    );

    // ========================================================
    // EXISTING SEED ORDER DATA
    // ========================================================

    const orderInput = {
      itemName:
        "Indi Tandoori Paneer",

      variant:
        "medium",

      quantity: 1,

      addons: [],
    };

    // ========================================================
    // CREATE ORDER
    // ========================================================

    const order =
      await createOrder(
        [orderInput],
        MAIN_OUTLET_ID
      );

    console.log(
      "Order created successfully:"
    );

    console.log(
      JSON.stringify(
        order,
        null,
        2
      )
    );

    console.log(
      "\nSeed order completed successfully."
    );
  } catch (error) {
    console.error(
      "\nSeed order failed:"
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