import "dotenv/config";
import mongoose from "mongoose";

import {
  Outlet,
} from "./outlet.model.js";

import {
  CounterUser,
} from "../counter/counterUser.model.js";

const MAIN_OUTLET_CODE =
  "MAIN";

const MAIN_OUTLET_NAME =
  "Pizza With Yaar - Main Outlet";

const run = async () => {
  try {
    if (!process.env.MONGODB_URI) {
      throw new Error(
        "MONGODB_URI is not configured"
      );
    }

    const uri =
      process.env.MONGODB_URI;

    // Safety check:
    // This script is intended ONLY for staging.
    if (
      !uri.includes(
        "pizza-with-yaar-staging"
      )
    ) {
      throw new Error(
        "SAFETY STOP: This does not look like the staging database. Expected pizza-with-yaar-staging in MONGODB_URI."
      );
    }

    console.log(
      "Connecting to STAGING database..."
    );

    await mongoose.connect(uri);

    console.log(
      "MongoDB connected."
    );

    // ----------------------------------------------------------
    // 1. Find or create MAIN outlet
    // ----------------------------------------------------------

    let outlet =
      await Outlet.findOne({
        code: MAIN_OUTLET_CODE,
      });

    if (!outlet) {
      outlet =
        await Outlet.create({
          code:
            MAIN_OUTLET_CODE,
          name:
            MAIN_OUTLET_NAME,
          active: true,
        });

      console.log(
        `Created outlet: ${outlet.code} (${outlet._id})`
      );
    } else {
      console.log(
        `Outlet already exists: ${outlet.code} (${outlet._id})`
      );
    }

    // ----------------------------------------------------------
    // 2. Find counter users without outletId
    // ----------------------------------------------------------

    const usersWithoutOutlet =
      await CounterUser.find({
        $or: [
          {
            outletId: {
              $exists: false,
            },
          },
          {
            outletId: null,
          },
        ],
      }).select(
        "_id userId name active"
      );

    console.log(
      `Users without outletId: ${usersWithoutOutlet.length}`
    );

    // ----------------------------------------------------------
    // 3. Assign MAIN outlet
    // ----------------------------------------------------------

    if (
      usersWithoutOutlet.length > 0
    ) {
      const result =
        await CounterUser.updateMany(
          {
            $or: [
              {
                outletId: {
                  $exists: false,
                },
              },
              {
                outletId: null,
              },
            ],
          },
          {
            $set: {
              outletId:
                outlet._id,
            },
          }
        );

      console.log(
        `Assigned MAIN outlet to ${result.modifiedCount} counter user(s).`
      );
    } else {
      console.log(
        "No counter users needed migration."
      );
    }

    // ----------------------------------------------------------
    // 4. Verification
    // ----------------------------------------------------------

    const allUsers =
      await CounterUser.find({})
        .select(
          "userId name outletId active"
        )
        .lean();

    console.log(
      "\nCounter users after migration:"
    );

    for (
      const user of allUsers
    ) {
      console.log(
        JSON.stringify(
          {
            userId:
              user.userId,
            name:
              user.name,
            outletId:
              user.outletId
                ?.toString() ??
              null,
            active:
              user.active,
          },
          null,
          2
        )
      );
    }

    const usersStillWithoutOutlet =
      await CounterUser.countDocuments({
        $or: [
          {
            outletId: {
              $exists: false,
            },
          },
          {
            outletId: null,
          },
        ],
      });

    if (
      usersStillWithoutOutlet > 0
    ) {
      throw new Error(
        `Migration verification failed: ${usersStillWithoutOutlet} counter user(s) still have no outletId.`
      );
    }

    console.log(
      "\nSTAGING OUTLET MIGRATION SUCCESSFUL."
    );
  } catch (error) {
    console.error(
      "\nSTAGING OUTLET MIGRATION FAILED:"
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