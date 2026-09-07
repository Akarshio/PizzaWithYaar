import "dotenv/config";
import mongoose from "mongoose";

const uri = process.env.MONGODB_URI || process.env.MONGO_URI || "";

const run = async () => {
  if (!uri) {
    throw new Error("MONGODB_URI or MONGO_URI is required");
  }

  await mongoose.connect(uri);

  try {
    const db = mongoose.connection.db;
    if (!db) throw new Error("MongoDB database is not available");

    const legacy = db.collection("coupons");
    const customerCoupons = db.collection("customer_coupons");
    const usages = db.collection("couponusages");
    const redemptions = db.collection("couponredemptions");

    const legacyCount = await legacy.countDocuments();
    const customerCouponCount = await customerCoupons.countDocuments();

    if (legacyCount === 0) {
      console.log("No legacy coupons collection data found. Nothing to clean.");
      return;
    }

    if (customerCouponCount < legacyCount) {
      throw new Error(
        `Refusing cleanup: legacy coupons=${legacyCount}, customer_coupons=${customerCouponCount}. Run/verify migration first.`,
      );
    }

    const legacyIds = await legacy.distinct("_id");
    const missing = await customerCoupons.countDocuments({ _id: { $in: legacyIds } });

    if (missing !== legacyIds.length) {
      throw new Error(
        `Refusing cleanup: ${legacyIds.length - missing} legacy coupon IDs are missing from customer_coupons.`,
      );
    }

    // The usage/redemption documents keep the same coupon _id values, so
    // changing the Mongoose ref to CustomerCoupon does not require rewriting IDs.
    // Remove obsolete Offer linkage fields from migrated customer coupons.
    await customerCoupons.updateMany(
      {},
      { $unset: { applicableOfferIds: "", stackableWithOffer: "" } },
    );

    await legacy.drop();

    console.log(`Cleaned ${legacyCount} legacy coupon documents and dropped the coupons collection.`);
    console.log(`couponusages documents retained: ${await usages.countDocuments()}`);
    console.log(`couponredemptions documents retained: ${await redemptions.countDocuments()}`);
  } finally {
    await mongoose.disconnect();
  }
};

void run().catch((error) => {
  console.error("Legacy customer coupon cleanup failed:", error);
  process.exit(1);
});
