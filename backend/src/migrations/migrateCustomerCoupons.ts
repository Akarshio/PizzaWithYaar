import dotenv from "dotenv";
import mongoose from "mongoose";
import { connectDB } from "../db/connection.js";

dotenv.config();

const run = async () => {
  await connectDB();
  const source = mongoose.connection.collection("coupons");
  const target = mongoose.connection.collection("customer_coupons");
  const existing = await target.countDocuments();
  if (existing > 0) {
    console.log(`customer_coupons already contains ${existing} documents; no migration needed.`);
    await mongoose.disconnect();
    return;
  }
  const docs = await source.find({}).toArray();
  if (!docs.length) {
    console.log("No legacy coupon documents found.");
    await mongoose.disconnect();
    return;
  }
  await target.insertMany(docs);
  console.log(`Migrated ${docs.length} coupons to customer_coupons with original IDs preserved.`);
  await mongoose.disconnect();
};

run().catch(async (error) => {
  console.error("Customer coupon migration failed:", error);
  await mongoose.disconnect();
  process.exit(1);
});
