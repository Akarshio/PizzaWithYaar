import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB } from "../db/connection.js";
import { MenuItem } from "../modules/menu/menu.model.js";

dotenv.config();

const BASE = "https://assets.pizzawithyaar.com/webp/menu";

const mappings = [
  ["Veg Pizza", "Farmhouse", "farmhouse.webp"],
  ["Veg Pizza", "Indi Tandoori Paneer", "indi-tandoori-paneer.webp"],
  ["Veg Pizza", "Veg Extravaganza", "veg-extravaganza.webp"],
  ["Veg Pizza", "Peppy Paneer", "peppy-paneer.webp"],
  ["Veg Pizza", "Makhni Paneer Capsicum", "makhni-paneer-capsicum.webp"],
  ["Veg Pizza", "Sweet Chilli Veggie", "sweet-chilli-veggie.webp"],
  ["Veg Pizza", "Mushroom & Tandoori Paneer", "mushroom-tandoori-paneer.webp"],
  ["Veg Pizza", "Cheese Corn & Onion", "cheese-corn-onion.webp"],
  ["Veg Pizza", "Cheese Corn", "cheese-corn.webp"],
  ["Veg Pizza", "Paneer Capsicum", "paneer-capsicum.webp"],
  ["Veg Pizza", "Fresh Veggie", "fresh-veggie.webp"],
  ["Veg Pizza", "Paneer Onion Capsicum", "paneer-onion-capsicum.webp"],

  ["Heart Shape Pizza", "Cheese Corn", "heart-cheese-corn.webp"],
  ["Heart Shape Pizza", "Mushroom & Paneer", "heart-mushroom-paneer.webp"],
  ["Heart Shape Pizza", "Indi Tandoori Paneer", "heart-indi-tandoori-paneer.webp"],

  ["Momo", "Veg Masala Momo", "veg-masala-momo.webp"],
  ["Momo", "Paneer Masala Momo", "paneer-masala-momo.webp"],

  ["Dessert", "Choco Lava Cake", "choco-lava-cake.webp"],
] as const;

const main = async (): Promise<void> => {
  try {
    await connectDB();

    let updated = 0;

    for (const [category, name, file] of mappings) {
      const imageUrl = `${BASE}/${file}`;

      const result = await MenuItem.updateMany(
        {
          category,
          name: { $regex: `^${name}$`, $options: "i" },
        },
        {
          $set: { imageUrl },
        },
      );

      console.log(
        `${category} :: ${name} -> ${file} :: matched=${result.matchedCount} modified=${result.modifiedCount}`,
      );

      updated += result.modifiedCount;
    }

    console.log(`\nDone. Modified ${updated} menu record(s).`);
    console.log("Items without supplied images were intentionally left unchanged.");

    await mongoose.connection.close();
  } catch (error) {
    console.error("Menu image migration failed:", error);
    try {
      await mongoose.connection.close();
    } catch {}
    process.exit(1);
  }
};

void main();
