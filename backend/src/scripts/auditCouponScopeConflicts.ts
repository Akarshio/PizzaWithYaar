import "dotenv/config";
import mongoose from "mongoose";
import { CustomerCoupon } from "../modules/coupons/customerCoupon.model.js";
import { normalizeCouponCode } from "../modules/coupons/coupon.rules.js";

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
    const coupons = await CustomerCoupon.find({}).select("code scope outletId active campaignId").lean();
    const grouped = new Map<string, typeof coupons>();
    for (const coupon of coupons) {
      const code = normalizeCouponCode(coupon.code);
      const group = grouped.get(code) ?? [];
      group.push(coupon);
      grouped.set(code, group);
    }

    const conflicts: Array<Record<string, unknown>> = [];
    const coexistence: Array<Record<string, unknown>> = [];
    for (const [code, group] of grouped) {
      const explicitGlobal = group.filter((coupon) => coupon.scope === "all_outlets");
      const legacyGlobal = group.filter((coupon) => coupon.scope === undefined && !coupon.outletId);
      const specifics = group.filter((coupon) =>
        coupon.scope === "specific_outlet" || (coupon.scope === undefined && Boolean(coupon.outletId)),
      );
      const malformedSpecifics = group.filter((coupon) => coupon.scope === "specific_outlet" && !coupon.outletId);
      const malformedGlobals = explicitGlobal.filter((coupon) => Boolean(coupon.outletId));
      for (const coupon of malformedSpecifics) {
        conflicts.push({
          code,
          type: "SPECIFIC_OUTLET_MISSING_OUTLET",
          couponIds: [String(coupon._id)],
          note: "The coupon declares Specific Outlet scope without a saved outlet. No records were changed.",
        });
      }
      for (const coupon of malformedGlobals) {
        conflicts.push({
          code,
          type: "ALL_OUTLETS_HAS_OUTLET_ASSOCIATION",
          couponIds: [String(coupon._id)],
          outletId: String(coupon.outletId),
          note: "The coupon declares All Outlets scope but also has a saved outlet association. No records were changed.",
        });
      }
      const byOutlet = new Map<string, typeof specifics>();
      for (const coupon of specifics) {
        const outletId = String(coupon.outletId ?? "");
        const entries = byOutlet.get(outletId) ?? [];
        entries.push(coupon);
        byOutlet.set(outletId, entries);
      }

      for (const [outletId, entries] of byOutlet) {
        if (entries.length > 1) {
          conflicts.push({
            code,
            type: "DUPLICATE_SPECIFIC_OUTLET_SCOPE",
            outletId,
            couponIds: entries.map((entry) => String(entry._id)),
            note: "Existing normalized code has more than one configuration for the same outlet; no records were changed.",
          });
        }
      }
      if (explicitGlobal.length && group.length > 1) {
        conflicts.push({
          code,
          type: "ALL_OUTLETS_SCOPE_OVERLAP",
          couponIds: group.map((entry) => String(entry._id)),
          scopes: group.map((entry) => ({ scope: entry.scope ?? (entry.outletId ? "specific_outlet" : "legacy_global"), outletId: entry.outletId ? String(entry.outletId) : null, active: entry.active })),
          note: "An explicit All Outlets configuration overlaps another configuration with this normalized code.",
        });
      }
      if (legacyGlobal.length > 1) {
        conflicts.push({
          code,
          type: "DUPLICATE_LEGACY_GLOBAL_SCOPE",
          couponIds: legacyGlobal.map((entry) => String(entry._id)),
          note: "More than one legacy null-outlet global configuration exists for this normalized code.",
        });
      }
      if (
        legacyGlobal.length &&
        specifics.length &&
        !explicitGlobal.length &&
        malformedSpecifics.length === 0 &&
        byOutlet.size === specifics.length
      ) {
        coexistence.push({
          code,
          legacyGlobalCouponId: String(legacyGlobal[0]!._id),
          specificCouponIds: specifics.map((entry) => String(entry._id)),
          note: "Retained legacy exact-outlet override behavior; this is not rewritten by the audit.",
        });
      }
    }

    console.log(JSON.stringify({
      mode: "read-only-dry-run",
      environment: "staging",
      database: mongoose.connection.name,
      couponsScanned: coupons.length,
      normalizedCodesScanned: grouped.size,
      conflictingGroups: conflicts.length,
      permittedLegacyFallbackGroups: coexistence.length,
      conflicts,
      permittedLegacyFallbacks: coexistence,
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
