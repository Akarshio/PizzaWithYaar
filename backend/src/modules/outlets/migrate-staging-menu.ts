import "dotenv/config";

import mongoose from "mongoose";

import { Outlet } from "./outlet.model.js";
import { MenuItem } from "../menu/menu.model.js";
import { AddOn } from "../menu/addon.model.js";

const MAIN_OUTLET_CODE = "MAIN";

const run = async () => {
  try {
    const uri = process.env.MONGODB_URI;

    if (!uri) {
      throw new Error(
        "MONGODB_URI is not configured"
      );
    }

    if (!uri.includes("pizza-with-yaar-staging")) {
      throw new Error(
        "SAFETY STOP: This migration only runs against pizza-with-yaar-staging."
      );
    }

    await mongoose.connect(uri);

    const outlet =
      await Outlet.findOne({
        code: MAIN_OUTLET_CODE,
      });

    if (!outlet) {
      throw new Error(
        "MAIN outlet was not found. Run the outlet migration first."
      );
    }

    console.log(
      `Using MAIN outlet: ${outlet._id.toString()}`
    );

    const menuResult =
      await MenuItem.updateMany(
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
            outletId: outlet._id,
          },
        }
      );

    const addonResult =
      await AddOn.updateMany(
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
            outletId: outlet._id,
          },
        }
      );

    console.log(
      `Menu items migrated: ${menuResult.modifiedCount}`
    );

    console.log(
      `Add-ons migrated: ${addonResult.modifiedCount}`
    );

    const menuWithoutOutlet =
      await MenuItem.countDocuments({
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

    const addonsWithoutOutlet =
      await AddOn.countDocuments({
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
      menuWithoutOutlet > 0 ||
      addonsWithoutOutlet > 0
    ) {
      throw new Error(
        `Verification failed. Menu without outlet: ${menuWithoutOutlet}; add-ons without outlet: ${addonsWithoutOutlet}`
      );
    }

    console.log(
      "STAGING MENU / ADD-ON MIGRATION SUCCESSFUL."
    );
  } catch (error) {
    console.error(
      "STAGING MENU / ADD-ON MIGRATION FAILED:"
    );
    console.error(error);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
};

run();
