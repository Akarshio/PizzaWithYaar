import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB } from "./db/connection.js";
import { AddOn } from "./modules/menu/addon.model.js";

dotenv.config();

const addons = [
  {
    name: "Extra Cheese",
    prices: {
      regular: 49,
      medium: 79,
      big: 109,
    },
    active: true,
  },
  {
    name: "Cheese Burst",
    prices: {
      regular: 59,
      medium: 89,
      big: 119,
    },
    active: true,
  },
  {
    name: "Thin Crust",
    prices: {
      regular: 19,
      medium: 19,
      big: 19,
    },
    active: true,
  },
];

const seedAddons = async (): Promise<void> => {
  try {
    await connectDB();

    await AddOn.deleteMany({});
    await AddOn.insertMany(addons);

    console.log(`✅ ${addons.length} add-ons inserted successfully`);

    await mongoose.connection.close();
    process.exit(0);
  } catch (error) {
    console.error("❌ Add-on seeding failed:", error);

    await mongoose.connection.close();
    process.exit(1);
  }
};

seedAddons();