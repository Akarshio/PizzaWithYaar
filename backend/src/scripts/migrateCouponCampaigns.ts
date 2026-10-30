import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import mongoose from "mongoose";

type Raw = Record<string, any>;

type Conflict = {
  code: string;
  message: string;
  details?: Record<string, unknown>;
};

const applyMode = process.argv.includes("--apply");
const reportPath = path.resolve(process.env.COUPON_MIGRATION_REPORT_PATH ?? "coupon-campaign-reconciliation-report.json");
const normalizeCode = (value: unknown) => String(value ?? "").trim().toUpperCase();
const idText = (value: unknown) => value == null ? "" : String(value);
const countOf = (value: unknown) => Number.isFinite(Number(value)) ? Number(value) : 0;
const isValidCounter = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;
const timeOf = (value: unknown) => {
  const date = value instanceof Date ? value : new Date(String(value ?? ""));
  return Number.isNaN(date.getTime()) ? null : date;
};
const same = (left: unknown, right: unknown) => idText(left) === idText(right);
const collection = (name: string) => {
  const db = mongoose.connection.db;
  if (!db) throw new Error("Database connection is not available");
  return db.collection<Raw>(name);
};
const readIndexesOrEmpty = async (target: ReturnType<typeof collection>): Promise<Raw[]> => {
  try {
    return await target.listIndexes().toArray() as unknown as Raw[];
  } catch (error) {
    const databaseError = error as { code?: number; codeName?: string };
    // A not-yet-created collection has no indexes. Permission/network errors
    // must abort the inspection rather than masquerade as an empty index set.
    if (databaseError.code === 26 || databaseError.codeName === "NamespaceNotFound") return [];
    throw error;
  }
};

async function main() {
  const uri = process.env.MONGODB_URI || process.env.MONGO_URI;
  if (!uri) throw new Error("Set MONGODB_URI (or MONGO_URI) before running coupon campaign reconciliation");
  if (applyMode && process.env.COUPON_MIGRATION_BACKUP_CONFIRMED !== "1") {
    throw new Error("Apply mode requires COUPON_MIGRATION_BACKUP_CONFIRMED=1 after a verified database backup");
  }

  // This script intentionally uses raw collections and disables automatic index
  // creation. It must not mutate data merely by importing the application's models.
  mongoose.set("autoIndex", false);
  await mongoose.connect(uri, { autoIndex: false });

  const coupons = collection("customer_coupons");
  const legacyCoupons = collection("coupons");
  const redemptions = collection("couponredemptions");
  const usages = collection("couponusages");
  const orders = collection("orders");
  const campaignUsages = collection("coupon_campaign_usages");
  const campaignCustomerUsages = collection("coupon_campaign_customer_usages");
  const paymentsCollection = collection("payments");

  const [couponDocs, legacyDocs, redemptionDocs, usageDocs, orderDocs, paymentDocs, campaignUsageDocs, campaignCustomerUsageDocs, indexes, redemptionIndexes, usageIndexes, campaignCustomerUsageIndexes] = await Promise.all([
    coupons.find({}).toArray(),
    legacyCoupons.find({}).toArray(),
    redemptions.find({}).toArray(),
    usages.find({}).toArray(),
    orders.find({}).toArray(),
    paymentsCollection.find({}).toArray(),
    campaignUsages.find({}).toArray(),
    campaignCustomerUsages.find({}).toArray(),
    readIndexesOrEmpty(coupons),
    readIndexesOrEmpty(redemptions),
    readIndexesOrEmpty(usages),
    readIndexesOrEmpty(campaignCustomerUsages),
  ]);

  const conflicts: Conflict[] = [];
  const addConflict = (code: string, message: string, details?: Record<string, unknown>) => conflicts.push({ code, message, ...(details ? { details } : {}) });
  const couponById = new Map(couponDocs.map((doc) => [idText(doc._id), doc]));
  const orderById = new Map(orderDocs.map((doc) => [idText(doc._id), doc]));
  const paymentsByOrderId = new Map<string, Raw[]>();
  for (const payment of paymentDocs) {
    const orderKey = idText(payment.orderId);
    const linked = paymentsByOrderId.get(orderKey) ?? [];
    linked.push(payment);
    paymentsByOrderId.set(orderKey, linked);
  }
  const usageByCouponCustomer = new Map<string, Raw>();
  const redemptionByCoupon = new Map<string, Raw[]>();
  const redemptionByCampaign = new Map<string, Raw[]>();
  const redemptionByCampaignCustomer = new Map<string, Raw[]>();
  const configByCampaign = new Map<string, Raw[]>();
  const normalizedCodeScope = new Map<string, string>();
  const duplicateLegacyUsageKeys = new Map<string, string[]>();
  const hasUniqueIndex = (list: Raw[], keys: string[]) => list.some((index) =>
    index.unique === true &&
    JSON.stringify(Object.keys(index.key ?? {})) === JSON.stringify(keys) &&
    keys.every((key) => index.key?.[key] === 1),
  );
  const hasAnyIndex = (list: Raw[], keys: string[]) => list.some((index) =>
    JSON.stringify(Object.keys(index.key ?? {})) === JSON.stringify(keys) &&
    keys.every((key) => index.key?.[key] === 1),
  );
  const legacyMissingIds = legacyDocs.filter((doc) => !couponById.has(idText(doc._id))).map((doc) => idText(doc._id));
  const legacyCounterMismatches = legacyDocs.flatMap((legacy) => {
    const current = couponById.get(idText(legacy._id));
    if (!current) return [];
    const legacyCount = countOf(legacy.usedCount);
    const currentCount = countOf(current.usedCount);
    return legacyCount === currentCount ? [] : [{ couponId: idText(legacy._id), legacyUsedCount: legacyCount, customerCouponUsedCount: currentCount }];
  });

  if (legacyMissingIds.length) {
    addConflict("LEGACY_COUPON_NOT_MIGRATED", "Legacy coupon documents are missing from customer_coupons; migrate/reconcile them before campaign migration.", { missingIds: legacyMissingIds.slice(0, 100), count: legacyMissingIds.length });
  }
  if (legacyCounterMismatches.length) {
    addConflict("LEGACY_COUNTER_MISMATCH", "Legacy Coupon and active CustomerCoupon counters differ for the same ID. Inspect the source records before proceeding.", { mismatches: legacyCounterMismatches.slice(0, 100), count: legacyCounterMismatches.length });
  }

  for (const coupon of couponDocs) {
    const code = normalizeCode(coupon.code);
    if (!code) {
      addConflict("EMPTY_COUPON_CODE", "A coupon has an empty code after normalization.", { couponId: idText(coupon._id) });
      continue;
    }
    const outletId = coupon.outletId == null ? "GLOBAL" : idText(coupon.outletId);
    if (coupon.outletId != null && !mongoose.isValidObjectId(coupon.outletId)) {
      addConflict("INVALID_OUTLET_ID", "An outlet-specific coupon has an invalid outletId.", { couponId: idText(coupon._id), outletId });
    }
    const scopedKey = `${code}::${outletId}`;
    const previousId = normalizedCodeScope.get(scopedKey);
    if (previousId && previousId !== idText(coupon._id)) {
      addConflict("DUPLICATE_CODE_SCOPE", "Multiple coupons normalize to the same code and outlet/global scope; resolve manually before creating the unique compound index.", { code, outletId, couponIds: [previousId, idText(coupon._id)] });
    } else {
      normalizedCodeScope.set(scopedKey, idText(coupon._id));
    }

    const campaignId = idText(coupon.campaignId ?? coupon._id);
    if (!mongoose.isValidObjectId(campaignId)) {
      addConflict("INVALID_CAMPAIGN_ID", "A coupon's configured campaignId is not a valid MongoDB ObjectId.", { couponId: idText(coupon._id), campaignId });
    }
    const configs = configByCampaign.get(campaignId) ?? [];
    configs.push(coupon);
    configByCampaign.set(campaignId, configs);
    if (configs.some((item) => normalizeCode(item.code) !== code)) {
      addConflict("CAMPAIGN_CODE_MISMATCH", "Coupons sharing a campaignId must use the same normalized code; do not merge unrelated campaigns.", { campaignId, couponIds: configs.map((item) => idText(item._id)), codes: [...new Set(configs.map((item) => normalizeCode(item.code)))] });
    }
    if (coupon.totalUsageLimit !== null && coupon.totalUsageLimit !== undefined && (typeof coupon.totalUsageLimit !== "number" || !Number.isFinite(coupon.totalUsageLimit) || coupon.totalUsageLimit < 1)) {
      addConflict("INVALID_TOTAL_LIMIT", "A configured campaign usage limit is zero/invalid; current semantics are ambiguous and redemption migration must stop.", { couponId: idText(coupon._id), totalUsageLimit: coupon.totalUsageLimit });
    }
    if (coupon.perCustomerLimit !== null && coupon.perCustomerLimit !== undefined && (typeof coupon.perCustomerLimit !== "number" || !Number.isFinite(coupon.perCustomerLimit) || coupon.perCustomerLimit < 1)) {
      addConflict("INVALID_PER_CUSTOMER_LIMIT", "A configured per-customer limit is zero/invalid; reconcile it before preserving eligibility.", { couponId: idText(coupon._id), perCustomerLimit: coupon.perCustomerLimit });
    }
    if (!isValidCounter(coupon.usedCount)) {
      addConflict("INVALID_COUPON_COUNTER", "Coupon usedCount is invalid.", { couponId: idText(coupon._id), usedCount: coupon.usedCount });
    }
  }

  for (const usage of usageDocs) {
    const key = `${idText(usage.couponId)}::${idText(usage.customerId)}`;
    if (usageByCouponCustomer.has(key)) {
      const duplicateIds = duplicateLegacyUsageKeys.get(key) ?? [idText(usageByCouponCustomer.get(key)?._id)];
      duplicateIds.push(idText(usage._id));
      duplicateLegacyUsageKeys.set(key, duplicateIds);
      addConflict("DUPLICATE_LEGACY_CUSTOMER_USAGE", "Duplicate per-coupon/per-customer usage rows exist.", { key, usageIds: duplicateIds });
    }
    usageByCouponCustomer.set(key, usage);
    if (!couponById.has(idText(usage.couponId))) addConflict("ORPHAN_CUSTOMER_USAGE", "Customer usage references a missing coupon.", { couponId: idText(usage.couponId), customerId: idText(usage.customerId) });
    if (!isValidCounter(usage.usedCount)) addConflict("INVALID_CUSTOMER_USAGE_COUNTER", "A per-coupon customer usage counter is invalid.", { key, usedCount: usage.usedCount });
  }

  // Existing CouponRedemption rows are the authoritative current reservations:
  // the legacy release path deletes a redemption when it releases a use. If a
  // row conflicts with its order/payment state, stop instead of guessing.
  for (const redemption of redemptionDocs) {
    const couponId = idText(redemption.couponId);
    const customerId = idText(redemption.customerId);
    const orderId = idText(redemption.orderId);
    const coupon = couponById.get(couponId);
    const order = orderById.get(orderId);
    if (!coupon) {
      addConflict("ORPHAN_REDEMPTION", "A redemption references a missing customer coupon.", { redemptionId: idText(redemption._id), couponId, orderId });
      continue;
    }
    if (!order) {
      addConflict("REDEMPTION_ORDER_MISSING", "A redemption references an order that no longer exists; do not infer whether its use should count.", { redemptionId: idText(redemption._id), couponId, orderId });
      continue;
    }
    if (!same(order.customerId, redemption.customerId) || !same(order.coupon?.couponId, redemption.couponId)) {
      addConflict("REDEMPTION_ORDER_MISMATCH", "Redemption customer/coupon does not match the linked order snapshot.", { redemptionId: idText(redemption._id), couponId, customerId, orderId, orderCustomerId: idText(order.customerId), orderCouponId: idText(order.coupon?.couponId) });
    }
    if (normalizeCode(redemption.code) !== normalizeCode(coupon.code) || normalizeCode(order.coupon?.code) !== normalizeCode(coupon.code)) {
      addConflict("REDEMPTION_CODE_MISMATCH", "Redemption/order coupon code differs from the current coupon code.", { redemptionId: idText(redemption._id), couponId, redemptionCode: redemption.code, orderCode: order.coupon?.code, couponCode: coupon.code });
    }
    if (coupon.outletId != null && !same(coupon.outletId, order.outletId)) {
      addConflict("REDEMPTION_OUTLET_MISMATCH", "A redemption order outlet does not match its outlet-specific coupon.", { redemptionId: idText(redemption._id), couponId, couponOutletId: idText(coupon.outletId), orderOutletId: idText(order.outletId) });
    }
    const orderStatus = String(order.orderStatus ?? "").toLowerCase();
    const orderPaymentStatus = String(order.paymentStatus ?? "").toLowerCase();
    const linkedPayments = paymentsByOrderId.get(orderId) ?? [];
    const terminalPayment = linkedPayments.find((payment) =>
      ["failed", "cancelled", "canceled", "refunded"].includes(String(payment.status ?? "").toLowerCase()) ||
      ["failed", "cancelled", "canceled", "refunded"].includes(String(payment.upiStatus ?? "").toLowerCase()) ||
      ["failed", "cancelled", "canceled", "refunded", "user_dropped", "expired"].includes(String(payment.cashfreeStatus ?? "").toLowerCase()),
    );
    if (["cancelled", "canceled", "refunded", "failed"].includes(orderStatus) || orderPaymentStatus === "failed" || terminalPayment) {
      addConflict("REDEMPTION_TERMINAL_ORDER", "A redemption remains attached to an order/payment whose status may require the existing usage-release policy. Inspect and resolve it before migration.", { redemptionId: idText(redemption._id), orderId, orderStatus: order.orderStatus, paymentStatus: order.paymentStatus, paymentId: terminalPayment ? idText(terminalPayment._id) : null, paymentState: terminalPayment ? { status: terminalPayment.status, upiStatus: terminalPayment.upiStatus, cashfreeStatus: terminalPayment.cashfreeStatus } : null });
    }

    const couponRedemptions = redemptionByCoupon.get(couponId) ?? [];
    couponRedemptions.push(redemption);
    redemptionByCoupon.set(couponId, couponRedemptions);
    const campaignId = idText(coupon.campaignId ?? coupon._id);
    const campaignRedemptions = redemptionByCampaign.get(campaignId) ?? [];
    campaignRedemptions.push(redemption);
    redemptionByCampaign.set(campaignId, campaignRedemptions);
    const customerKey = `${campaignId}::${customerId}`;
    const customerRedemptions = redemptionByCampaignCustomer.get(customerKey) ?? [];
    customerRedemptions.push(redemption);
    redemptionByCampaignCustomer.set(customerKey, customerRedemptions);
  }

  // Cross-check the reverse direction too: a live/non-terminal order snapshot
  // with a coupon but no matching redemption is a historical gap even if some
  // aggregate totals happen to equal each other. Terminal orders may legitimately
  // have no row because the existing release path deletes it; their counter
  // mismatches are handled separately above rather than guessed here.
  const redemptionPairKeys = new Set(redemptionDocs.map((redemption) =>
    `${idText(redemption.couponId)}::${idText(redemption.orderId)}`,
  ));
  for (const order of orderDocs) {
    const orderCouponId = idText(order.coupon?.couponId);
    if (!orderCouponId) continue;
    if (!couponById.has(orderCouponId)) {
      addConflict("ORDER_COUPON_CONFIG_MISSING", "An order snapshot references a coupon configuration missing from customer_coupons.", { orderId: idText(order._id), couponId: orderCouponId, code: order.coupon?.code });
      continue;
    }
    const pairKey = `${orderCouponId}::${idText(order._id)}`;
    if (redemptionPairKeys.has(pairKey)) continue;
    const orderStatus = String(order.orderStatus ?? "").toLowerCase();
    const orderPaymentStatus = String(order.paymentStatus ?? "").toLowerCase();
    const linkedPayments = paymentsByOrderId.get(idText(order._id)) ?? [];
    const terminalPayment = linkedPayments.some((payment) =>
      ["failed", "cancelled", "canceled", "refunded"].includes(String(payment.status ?? "").toLowerCase()) ||
      ["failed", "cancelled", "canceled", "refunded"].includes(String(payment.upiStatus ?? "").toLowerCase()) ||
      ["failed", "cancelled", "canceled", "refunded", "user_dropped", "expired"].includes(String(payment.cashfreeStatus ?? "").toLowerCase()),
    );
    const terminalOrder = ["cancelled", "canceled", "refunded", "failed"].includes(orderStatus) || orderPaymentStatus === "failed";
    if (!terminalOrder && !terminalPayment) {
      addConflict("ORDER_COUPON_WITHOUT_REDEMPTION", "A non-terminal order snapshot contains a coupon but has no matching CouponRedemption row; verify source history before migration.", { orderId: idText(order._id), couponId: orderCouponId, code: order.coupon?.code, orderStatus: order.orderStatus, paymentStatus: order.paymentStatus });
    }
  }

  // A single order must not count twice inside one shared campaign, even if
  // data corruption created redemptions against two outlet configurations.
  for (const [campaignId, campaignRedemptions] of redemptionByCampaign) {
    const byOrder = new Map<string, Raw[]>();
    for (const redemption of campaignRedemptions) {
      const list = byOrder.get(idText(redemption.orderId)) ?? [];
      list.push(redemption);
      byOrder.set(idText(redemption.orderId), list);
    }
    for (const [orderId, records] of byOrder) {
      if (records.length > 1) addConflict("DUPLICATE_CAMPAIGN_ORDER_REDEMPTION", "The same order has multiple redemptions inside one campaign; manual reconciliation is required.", { campaignId, orderId, redemptionIds: records.map((record) => idText(record._id)), couponIds: records.map((record) => idText(record.couponId)) });
    }
  }

  // Compare each legacy counter to current, order-linked redemption records.
  for (const coupon of couponDocs) {
    const couponId = idText(coupon._id);
    const couponRedemptions = redemptionByCoupon.get(couponId) ?? [];
    const expected = couponRedemptions.length;
    const stored = countOf(coupon.usedCount);
    if (stored !== expected) addConflict("COUPON_COUNTER_MISMATCH", "Coupon usedCount differs from current redemption/order records.", { couponId, storedUsedCount: stored, redemptionCount: expected });

    const usageByCustomer = new Map<string, Raw[]>();
    for (const redemption of couponRedemptions) {
      const key = idText(redemption.customerId);
      const list = usageByCustomer.get(key) ?? [];
      list.push(redemption);
      usageByCustomer.set(key, list);
    }
    for (const [customerId, customerRedemptions] of usageByCustomer) {
      const row = usageByCouponCustomer.get(`${couponId}::${customerId}`);
      if (!row || countOf(row.usedCount) !== customerRedemptions.length) {
        addConflict("COUPON_CUSTOMER_COUNTER_MISMATCH", "Legacy per-coupon customer usage does not match current redemptions.", { couponId, customerId, storedUsedCount: row ? countOf(row.usedCount) : null, redemptionCount: customerRedemptions.length });
      }
    }
    for (const usage of usageDocs.filter((item) => same(item.couponId, coupon._id))) {
      const actual = usageByCustomer.get(idText(usage.customerId))?.length ?? 0;
      if (countOf(usage.usedCount) !== actual) addConflict("ORPHANED_OR_MISMATCHED_CUSTOMER_USAGE", "A customer usage row differs from authoritative coupon redemptions.", { couponId, customerId: idText(usage.customerId), storedUsedCount: countOf(usage.usedCount), redemptionCount: actual });
    }
  }

  // Existing campaign-aggregate rows must match the order-linked source of
  // truth. Missing rows can be reconstructed only if all source rows reconcile.
  const storedCampaignRows = new Map(campaignUsageDocs.map((doc) => [idText(doc._id), doc]));
  for (const row of campaignUsageDocs) {
    if (!mongoose.isValidObjectId(row._id) || !isValidCounter(row.usedCount)) {
      addConflict("INVALID_CAMPAIGN_COUNTER", "A shared campaign usage counter is missing or is not a non-negative number.", { campaignId: idText(row._id), usedCount: row.usedCount });
    }
  }
  const expectedCampaignCounts = new Map<string, number>();
  for (const campaignId of configByCampaign.keys()) expectedCampaignCounts.set(campaignId, 0);
  for (const [campaignId, records] of redemptionByCampaign) {
    expectedCampaignCounts.set(campaignId, new Set(records.map((record) => idText(record.orderId))).size);
  }
  for (const [campaignId, configs] of configByCampaign) {
    const expected = expectedCampaignCounts.get(campaignId) ?? 0;
    const row = storedCampaignRows.get(campaignId);
    if (row && countOf(row.usedCount) !== expected) addConflict("CAMPAIGN_COUNTER_MISMATCH", "Existing shared campaign usage differs from distinct current redemption orders.", { campaignId, storedUsedCount: countOf(row.usedCount), redemptionCount: expected, couponIds: configs.map((item) => idText(item._id)) });
  }
  for (const [campaignId, row] of storedCampaignRows) {
    if (!configByCampaign.has(campaignId)) addConflict("ORPHAN_CAMPAIGN_USAGE", "A campaign usage row has no matching coupon configuration.", { campaignId, usedCount: row.usedCount });
  }

  const storedCampaignCustomerRows = new Map(campaignCustomerUsageDocs.map((doc) => [`${idText(doc.campaignId)}::${idText(doc.customerId)}`, doc]));
  for (const row of campaignCustomerUsageDocs) {
    if (!mongoose.isValidObjectId(row.campaignId) || !mongoose.isValidObjectId(row.customerId)) {
      addConflict("INVALID_CAMPAIGN_CUSTOMER_ID", "A campaign/customer aggregate row contains an invalid campaignId or customerId.", { campaignId: idText(row.campaignId), customerId: idText(row.customerId) });
    }
    if (!isValidCounter(row.usedCount)) {
      addConflict("INVALID_CAMPAIGN_CUSTOMER_COUNTER", "A shared campaign/customer usage counter is missing or is not a non-negative number.", { campaignId: idText(row.campaignId), customerId: idText(row.customerId), usedCount: row.usedCount });
    }
  }
  const expectedCampaignCustomerCounts = new Map<string, { campaignId: string; customerId: string; count: number; lastOrderId: string; lastUsedAt: Date | null }>();
  for (const [key, records] of redemptionByCampaignCustomer) {
    const sorted = [...records].sort((a, b) => (timeOf(a.createdAt)?.getTime() ?? 0) - (timeOf(b.createdAt)?.getTime() ?? 0));
    const last = sorted[sorted.length - 1];
    expectedCampaignCustomerCounts.set(key, {
      campaignId: key.split("::")[0],
      customerId: idText(last.customerId),
      count: new Set(records.map((record) => idText(record.orderId))).size,
      lastOrderId: String(last.orderReference ?? ""),
      lastUsedAt: timeOf(last.createdAt),
    });
  }
  for (const [key, row] of storedCampaignCustomerRows) {
    const expected = expectedCampaignCustomerCounts.get(key);
    if (!expected) {
      if (countOf(row.usedCount) !== 0) addConflict("ORPHAN_CAMPAIGN_CUSTOMER_USAGE", "A non-zero campaign/customer usage row has no corresponding current redemption records.", { key, usedCount: row.usedCount });
      continue;
    }
    if (countOf(row.usedCount) !== expected.count) addConflict("CAMPAIGN_CUSTOMER_COUNTER_MISMATCH", "Existing campaign/customer usage differs from current redemption orders.", { key, storedUsedCount: countOf(row.usedCount), redemptionCount: expected.count });
  }
  for (const [key, expected] of expectedCampaignCustomerCounts) {
    const row = storedCampaignCustomerRows.get(key);
    if (!row && expected.count <= 0) continue;
    // Missing rows are reconstructible from the redemption collection, provided
    // no other mismatch was found; they are not initialized to zero.
  }

  const oldUniqueCodeIndexes = indexes.filter((index) => index.unique === true && Object.keys(index.key ?? {}).length === 1 && index.key?.code === 1);
  const compoundIndexExists = indexes.some((index) => index.unique === true && index.key?.code === 1 && index.key?.outletId === 1);
  const redemptionIndexExists = hasUniqueIndex(redemptionIndexes, ["couponId", "orderId"]);
  const usageIndexExists = hasUniqueIndex(usageIndexes, ["couponId", "customerId"]);
  const campaignCustomerUsageIndexExists = hasUniqueIndex(campaignCustomerUsageIndexes, ["campaignId", "customerId"]);
  if (hasAnyIndex(redemptionIndexes, ["couponId", "orderId"]) && !redemptionIndexExists) {
    addConflict("NON_UNIQUE_REDEMPTION_INDEX", "A non-unique couponId/orderId index exists; inspect/remove it during the maintenance plan before adding the required unique protection.");
  }
  if (hasAnyIndex(usageIndexes, ["couponId", "customerId"]) && !usageIndexExists) {
    addConflict("NON_UNIQUE_USAGE_INDEX", "A non-unique couponId/customerId index exists; inspect/remove it during the maintenance plan before adding the required unique protection.");
  }
  if (hasAnyIndex(campaignCustomerUsageIndexes, ["campaignId", "customerId"]) && !campaignCustomerUsageIndexExists) {
    addConflict("NON_UNIQUE_CAMPAIGN_CUSTOMER_INDEX", "A non-unique campaignId/customerId index exists; inspect/remove it during the maintenance plan before adding the required unique protection.");
  }
  if (hasAnyIndex(indexes, ["code", "outletId"]) && !compoundIndexExists) {
    addConflict("NON_UNIQUE_CODE_OUTLET_INDEX", "A non-unique code/outletId index exists; inspect/remove it during the maintenance plan before adding the required unique protection.");
  }

  const seenCampaignCustomerRows = new Map<string, string>();
  for (const row of campaignCustomerUsageDocs) {
    const key = `${idText(row.campaignId)}::${idText(row.customerId)}`;
    const previous = seenCampaignCustomerRows.get(key);
    if (previous) {
      addConflict("DUPLICATE_CAMPAIGN_CUSTOMER_USAGE", "Multiple aggregate rows exist for the same campaign/customer key.", { key, usageIds: [previous, idText(row._id)] });
    } else {
      seenCampaignCustomerRows.set(key, idText(row._id));
    }
  }
  const campaignMappings = couponDocs.map((coupon) => ({
    couponId: idText(coupon._id),
    codeBefore: String(coupon.code ?? ""),
    codeAfter: normalizeCode(coupon.code),
    outletId: coupon.outletId == null ? null : idText(coupon.outletId),
    campaignIdBefore: coupon.campaignId == null ? null : idText(coupon.campaignId),
    campaignIdAfter: idText(coupon.campaignId ?? coupon._id),
    storedUsedCount: countOf(coupon.usedCount),
    redemptionCount: (redemptionByCoupon.get(idText(coupon._id)) ?? []).length,
  }));

  const report = {
    generatedAt: new Date().toISOString(),
    mode: applyMode ? "apply" : "dry-run",
    databaseName: mongoose.connection.name,
    sourceCounts: {
      customerCoupons: couponDocs.length,
      legacyCoupons: legacyDocs.length,
      legacyCounterMismatches: legacyCounterMismatches.length,
      orders: orderDocs.length,
      payments: paymentDocs.length,
      redemptions: redemptionDocs.length,
      perCouponCustomerUsageRows: usageDocs.length,
      campaignUsageRows: campaignUsageDocs.length,
      campaignCustomerUsageRows: campaignCustomerUsageDocs.length,
    },
    existingIndexes: {
      customerCoupons: indexes.map((index) => ({ name: index.name, key: index.key, unique: index.unique === true })),
      couponRedemptions: redemptionIndexes.map((index) => ({ name: index.name, key: index.key, unique: index.unique === true })),
      couponUsage: usageIndexes.map((index) => ({ name: index.name, key: index.key, unique: index.unique === true })),
      campaignCustomerUsage: campaignCustomerUsageIndexes.map((index) => ({ name: index.name, key: index.key, unique: index.unique === true })),
    },
    proposedIndexes: {
      dropUniqueCodeOnly: oldUniqueCodeIndexes.map((index) => index.name),
      createUniqueCodeOutlet: !compoundIndexExists,
      createUniqueCouponOrderRedemption: !redemptionIndexExists,
      createUniqueCouponCustomerUsage: !usageIndexExists,
      createUniqueCampaignCustomerUsage: !campaignCustomerUsageIndexExists,
    },
    campaignMappings,
    expectedCampaignUsage: [...configByCampaign.keys()].map((campaignId) => ({
      campaignId,
      couponIds: (configByCampaign.get(campaignId) ?? []).map((coupon) => idText(coupon._id)),
      existingUsedCount: storedCampaignRows.has(campaignId) ? countOf(storedCampaignRows.get(campaignId)?.usedCount) : null,
      resultingUsedCount: expectedCampaignCounts.get(campaignId) ?? 0,
    })),
    expectedCampaignCustomerUsage: [...expectedCampaignCustomerCounts.values()].map((value) => ({
      ...value,
      existingUsedCount: storedCampaignCustomerRows.has(`${value.campaignId}::${value.customerId}`)
        ? countOf(storedCampaignCustomerRows.get(`${value.campaignId}::${value.customerId}`)?.usedCount)
        : null,
    })),
    conflicts,
    applied: false,
    applyError: null as string | null,
    notes: [
      "Current CouponRedemption rows linked to matching Order snapshots are treated as current reservations/redemptions because the existing release path removes rows when it releases a use.",
      "Any inconsistent legacy counter, missing order, terminal order with a remaining redemption, or duplicate campaign/order redemption blocks apply mode.",
      "Non-terminal order snapshots that contain a coupon but lack a matching redemption row are conflicts; terminal orders without rows are not automatically counted or released.",
      "Unset totalUsageLimit is preserved as unlimited; explicit zero/invalid limits are conflicts and do not become unlimited.",
      "Coupons missing campaignId receive their own _id as the default campaign identity; matching code alone never merges potentially unrelated campaigns.",
      "The script does not reset or rewrite historical coupon usedCount or CouponUsage counters.",
    ],
  };

  if (applyMode && conflicts.length === 0) {
    try {
      // Maintenance window is required: index migration and code normalization are
      // not transactional in MongoDB. A verified mongodump is mandatory above.
      for (const index of oldUniqueCodeIndexes) {
        if (index.name && index.name !== "_id_") await coupons.dropIndex(index.name);
      }

      for (const coupon of couponDocs) {
        const update: Raw = {
          code: normalizeCode(coupon.code),
          outletId: coupon.outletId == null ? null : new mongoose.Types.ObjectId(idText(coupon.outletId)),
          campaignId: new mongoose.Types.ObjectId(idText(coupon.campaignId ?? coupon._id)),
        };
        await coupons.updateOne({ _id: coupon._id }, { $set: update });
      }

      for (const [campaignId, count] of expectedCampaignCounts) {
        await campaignUsages.updateOne(
          { _id: new mongoose.Types.ObjectId(campaignId) },
          { $setOnInsert: { usedCount: count, createdAt: new Date(), updatedAt: new Date() } },
          { upsert: true },
        );
      }
      for (const [key, expected] of expectedCampaignCustomerCounts) {
        await campaignCustomerUsages.updateOne(
          { campaignId: new mongoose.Types.ObjectId(expected.campaignId), customerId: new mongoose.Types.ObjectId(expected.customerId) },
          { $setOnInsert: {
            usedCount: expected.count,
            ...(expected.lastOrderId ? { lastOrderId: expected.lastOrderId } : {}),
            ...(expected.lastUsedAt ? { lastUsedAt: expected.lastUsedAt } : {}),
            createdAt: new Date(),
            updatedAt: new Date(),
          } },
          { upsert: true },
        );
        void key;
      }

      if (!redemptionIndexExists) {
        await redemptions.createIndex({ couponId: 1, orderId: 1 }, { unique: true, name: "coupon_redemption_coupon_order_unique" });
      }
      if (!usageIndexExists) {
        await usages.createIndex({ couponId: 1, customerId: 1 }, { unique: true, name: "coupon_usage_coupon_customer_unique" });
      }
      if (!campaignCustomerUsageIndexExists) {
        await campaignCustomerUsages.createIndex({ campaignId: 1, customerId: 1 }, { unique: true, name: "coupon_campaign_customer_unique" });
      }
      await coupons.createIndex({ code: 1, outletId: 1 }, { unique: true, name: "customer_coupon_code_outlet_unique" });
      report.applied = true;
      report.notes.push("Apply completed. Existing counters were not overwritten; aggregate records were inserted only when absent and derived from reconciled unique order redemptions.");
    } catch (error) {
      report.applyError = error instanceof Error ? error.message : String(error);
      report.notes.push("Apply failed after beginning non-transactional index/data changes. Keep writes stopped and restore the verified backup or repair from the report before deploying the new backend.");
      process.exitCode = 1;
    }
  } else if (applyMode && conflicts.length > 0) {
    report.notes.push("Apply aborted before any writes because reconciliation conflicts were detected.");
  }

  await fs.mkdir(path.dirname(reportPath), { recursive: true });
  await fs.writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({
    mode: report.mode,
    applied: report.applied,
    sourceCounts: report.sourceCounts,
    conflictCount: conflicts.length,
    conflicts: conflicts.slice(0, 50),
    reportPath,
  }, null, 2));

  if (applyMode && conflicts.length > 0) process.exitCode = 2;
}

main()
  .catch((error) => {
    console.error("Coupon campaign migration failed:", error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    if (mongoose.connection.readyState !== 0) await mongoose.disconnect();
  });
