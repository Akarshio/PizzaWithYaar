import "dotenv/config";
import mongoose from "mongoose";
import { Coupon } from "../modules/coupons/coupon.model.js";
import { CustomerCoupon } from "../modules/coupons/customerCoupon.model.js";

const run = async () => {
  await mongoose.connect(process.env.MONGODB_URI || process.env.MONGO_URI || "");
  try {
    const coupons = await Coupon.find({}).lean();
    let migrated = 0;

    for (const coupon of coupons) {
      // Use the native collection API so Mongoose timestamps do not collide
      // with $setOnInsert on createdAt/updatedAt.
      await CustomerCoupon.collection.updateOne(
        { _id: coupon._id },
        { $setOnInsert: coupon },
        { upsert: true },
      );
      migrated += 1;
    }

    console.log(`Migrated ${migrated} coupons to customer_coupons with original IDs preserved.`);
  } finally {
    await mongoose.disconnect();
  }
};

void run().catch((error) => {
  console.error(error);
  process.exit(1);
});
