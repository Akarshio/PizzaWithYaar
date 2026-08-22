import "dotenv/config";
import mongoose from "mongoose";

import { AdminUser } from "./src/modules/admin/adminUser.model.js";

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

    // --------------------------------------------------------
    // MANAGERS WITHOUT OUTLET
    // --------------------------------------------------------

    const result =
      await AdminUser.updateMany(
        {
          role: "manager",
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
      `Managers assigned to MAIN outlet: ${
        result.modifiedCount ?? 0
      }`
    );

    // --------------------------------------------------------
    // SAFETY: OWNERS MUST NOT HAVE AN OUTLET
    // --------------------------------------------------------

    await AdminUser.updateMany(
      {
        role: "owner",
      },
      {
        $set: {
          outletId: null,
        },
      }
    );

    // --------------------------------------------------------
    // VERIFY
    // --------------------------------------------------------

    const admins =
      await AdminUser.find({})
        .select(
          "name email role outletId active"
        )
        .sort({
          createdAt: 1,
        })
        .lean();

    console.log(
      "\nAdmins after migration:"
    );

    console.log(
      JSON.stringify(
        admins,
        null,
        2
      )
    );

    console.log(
      "\nSTAGING ADMIN OUTLET MIGRATION SUCCESSFUL."
    );
  } catch (error) {
    console.error(
      "\nSTAGING ADMIN OUTLET MIGRATION FAILED:"
    );

    console.error(error);

    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();
