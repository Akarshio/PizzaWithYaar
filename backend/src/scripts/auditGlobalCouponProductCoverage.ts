import "dotenv/config";
import mongoose from "mongoose";
import { CustomerCoupon } from "../modules/coupons/customerCoupon.model.js";
import { getGlobalProductCoverageReport } from "../modules/menu/globalProductCoverage.service.js";

const assertStagingTarget = (uri: string): void => {
  if (process.env.PWY_ENVIRONMENT !== "staging") {
    throw new Error("Refusing to connect: set PWY_ENVIRONMENT=staging explicitly");
  }
  const parsed = new URL(uri);
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!process.env.PWY_STAGING_DATABASE || process.env.PWY_STAGING_DATABASE.trim() !== database) {
    throw new Error("PWY_STAGING_DATABASE must exactly match the database name in the configured staging URI");
  }
  if (!process.env.PWY_STAGING_HOST || process.env.PWY_STAGING_HOST.trim().toLowerCase() !== parsed.hostname.toLowerCase()) {
    throw new Error("PWY_STAGING_HOST must exactly match the hostname in the configured staging URI");
  }
  if (/prod(uction)?/i.test(`${parsed.hostname} ${database}`)) {
    throw new Error("Refusing to connect to a host/database that appears to be Production");
  }
};

const main = async () => {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error("MONGODB_URI or MONGO_URI is required");
  assertStagingTarget(uri);
  mongoose.set("autoIndex", false);
  await mongoose.connect(uri, { autoIndex: false });
  try {
    const coupons = await CustomerCoupon.find({
      scope: "all_outlets",
      $or: [
        { selectedProductKeys: { $exists: true, $ne: [] } },
        { excludedProductKeys: { $exists: true, $ne: [] } },
        { selectedProducts: { $exists: true, $ne: [] } },
        { "excludedItems.products": { $exists: true, $ne: [] } },
      ],
    }).select("_id code scope active selectedProductKeys excludedProductKeys selectedProducts excludedItems").lean();

    const reports: Array<Record<string, unknown>> = [];
    for (const coupon of coupons) {
      try {
        const hasStableKeys = Boolean(coupon.selectedProductKeys?.length || coupon.excludedProductKeys?.length);
        const hasOutletLocalIds = Boolean(coupon.selectedProducts?.length || coupon.excludedItems?.products?.length);
        if (hasOutletLocalIds && !hasStableKeys) {
          reports.push({
            couponId: String(coupon._id),
            code: coupon.code,
            active: coupon.active,
            status: "INVALID_TARGET_CONFIGURATION",
            error: "Explicit All Outlets coupon contains only outlet-local product IDs; assign canonical globalProductKey targeting before activation.",
          });
          continue;
        }
        const report = await getGlobalProductCoverageReport(
          coupon.code,
          [...(coupon.selectedProductKeys ?? []), ...(coupon.excludedProductKeys ?? [])],
        );
        reports.push({ couponId: String(coupon._id), active: coupon.active, ...report });
      } catch (error) {
        reports.push({
          couponId: String(coupon._id),
          code: coupon.code,
          active: coupon.active,
          status: "INVALID_TARGET_CONFIGURATION",
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }

    console.log(JSON.stringify({
      mode: "read-only-dry-run",
      environment: "staging",
      database: mongoose.connection.name,
      globalProductTargetedCoupons: coupons.length,
      activeGlobalProductTargetedCoupons: coupons.filter((coupon) => coupon.active).length,
      reports,
      writesPerformed: false,
    }, null, 2));
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
