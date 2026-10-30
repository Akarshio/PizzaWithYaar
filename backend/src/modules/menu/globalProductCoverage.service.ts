import mongoose from "mongoose";
import { GlobalProductOutletCoverage } from "./globalProductOutletCoverage.model.js";
import { GlobalProductMappingAudit } from "./globalProductMappingAudit.model.js";
import { CustomerCoupon } from "../coupons/customerCoupon.model.js";
import { MenuItem } from "./menu.model.js";
import { Outlet } from "../outlets/outlet.model.js";
import { buildInitialGlobalProductKey, normalizeGlobalProductKey } from "./globalProductIdentity.js";

export type GlobalProductCoverageIssueStatus =
  | "MISSING_MAPPING"
  | "KEY_MISMATCH"
  | "AMBIGUOUS_MAPPING"
  | "INACTIVE_MAPPING"
  | "MAPPING_CONFLICT"
  | "STALE_TARGET_KEY"
  | "NO_ACTIVE_OUTLETS";

export type GlobalProductCoverageReportEntry = {
  globalProductKey: string;
  outletId: string;
  outletName: string;
  status: "MAPPED" | "CONFIRMED_NOT_SOLD" | GlobalProductCoverageIssueStatus;
  menuItemIds?: string[];
  candidateMenuItemIds?: string[];
  remappableCandidateMenuItemIds?: string[];
  menuItemNames?: string[];
  currentKeys?: Array<string | null>;
  manualResolution: string;
};

export type GlobalProductCoverageReport = {
  code: string;
  scope: "all_outlets";
  targetKeys: string[];
  checkedOutletCount: number;
  entries: GlobalProductCoverageReportEntry[];
  issues: GlobalProductCoverageReportEntry[];
};

export class GlobalProductMappingError extends Error {
  readonly report: GlobalProductCoverageReport;

  constructor(report: GlobalProductCoverageReport) {
    const issueSummary = report.issues.map((issue) =>
      `${issue.globalProductKey} @ ${issue.outletName}: ${issue.status} — ${issue.manualResolution}`,
    );
    super(
      `Coupon ${report.code} (All Outlets) cannot be activated/published because global product mapping coverage is unresolved. ${issueSummary.join("; ")}`,
    );
    this.name = "GlobalProductMappingError";
    this.report = report;
  }
}

const coverageId = (outletId: string | mongoose.Types.ObjectId, key: string) =>
  `${String(outletId)}:${key}`;

const safeInitialKey = (name: string, category: string): string | null => {
  try {
    return buildInitialGlobalProductKey(name, category);
  } catch {
    return null;
  }
};

type GlobalProductCandidateItem = {
  _id: { toString(): string };
  name: string;
  category: string;
  globalProductKey?: string | null;
};

/**
 * Keep report candidate discovery and remap authorization on the same rule.
 * A candidate must normalize to the requested key and must not have an audit
 * record showing that this exact MenuItem was deliberately remapped away.
 */
const isGlobalProductRemapCandidate = (
  item: GlobalProductCandidateItem,
  targetKey: string,
  remappedAwayIds: Set<string>,
): boolean =>
  safeInitialKey(item.name, item.category) === targetKey &&
  item.globalProductKey !== targetKey &&
  !remappedAwayIds.has(item._id.toString());

const normalizeRequiredTargetKeys = (code: string, values: unknown[]): string[] => {
  const normalized: string[] = [];
  for (const value of values) {
    const key = normalizeGlobalProductKey(value);
    if (!key) {
      throw new Error(`Coupon ${code} contains an empty or invalid global product target key; resolve the saved targeting before continuing`);
    }
    normalized.push(key);
  }
  return [...new Set(normalized)].sort();
};

/**
 * Read-only cross-outlet report for a new explicit All Outlets product-targeted
 * coupon. Every active outlet must either have exactly one active menu record
 * carrying the canonical key or have an owner-confirmed not-sold record.
 */
export const getGlobalProductCoverageReport = async (
  code: string,
  keysInput: string[],
): Promise<GlobalProductCoverageReport> => {
  const keys = normalizeRequiredTargetKeys(code, keysInput);
  const outlets = await Outlet.find({ active: true }).select("_id name").sort({ name: 1 }).lean();
  const outletIds = outlets.map((outlet) => outlet._id);
  const [menuItems, confirmations, remappedAwayRecords] = await Promise.all([
    outletIds.length
      ? MenuItem.find({ outletId: { $in: outletIds } })
        .select("_id outletId name category globalProductKey active")
        .lean()
      : Promise.resolve([]),
    keys.length && outletIds.length
      ? GlobalProductOutletCoverage.find({
          outletId: { $in: outletIds },
          globalProductKey: { $in: keys },
          status: "not_sold",
        }).select("outletId globalProductKey status reason").lean()
      : Promise.resolve([]),
    keys.length && outletIds.length
      ? GlobalProductMappingAudit.find({
          outletId: { $in: outletIds },
          previousGlobalProductKey: { $in: keys },
        }).select("outletId menuItemId previousGlobalProductKey newGlobalProductKey").lean()
      : Promise.resolve([]),
  ]);

  const entries: GlobalProductCoverageReportEntry[] = [];
  const activeMappingCountByKey = new Map<string, number>();

  if (!outlets.length && keys.length) {
    entries.push({
      globalProductKey: keys[0]!,
      outletId: "",
      outletName: "No active outlets",
      status: "NO_ACTIVE_OUTLETS",
      manualResolution: "Activate/restore the intended outlets before publishing an All Outlets product-targeted coupon.",
    });
  }

  for (const key of keys) {
    let activeMappingsForKey = 0;
    for (const outlet of outlets) {
      const outletId = outlet._id.toString();
      const itemsForOutlet = menuItems.filter((item) => item.outletId.toString() === outletId);
      const exact = itemsForOutlet.filter((item) => item.globalProductKey === key);
      const remappedAwayIds = new Set(remappedAwayRecords
        .filter((entry) => entry.outletId.toString() === outletId && entry.previousGlobalProductKey === key && entry.newGlobalProductKey !== key)
        .map((entry) => entry.menuItemId.toString()));
      const candidates = itemsForOutlet.filter((item) =>
        isGlobalProductRemapCandidate(item, key, remappedAwayIds),
      );
      const notSold = confirmations.some((entry) =>
        entry.outletId.toString() === outletId && entry.globalProductKey === key,
      );

      let status: GlobalProductCoverageReportEntry["status"];
      let manualResolution: string;
      const details = [...exact, ...candidates];

      if (exact.length + candidates.length > 1) {
        status = "AMBIGUOUS_MAPPING";
        manualResolution = "Keep exactly one authoritative menu item for this key in the outlet; manually reconcile duplicate or candidate records before activation.";
      } else if (candidates.length === 1) {
        status = "KEY_MISMATCH";
        manualResolution = `Review menu item ${String(candidates[0]!._id)} (${candidates[0]!.name}); it normalizes to this key but currently stores ${String(candidates[0]!.globalProductKey ?? "no key")}. Assign the canonical key only after confirming product identity.`;
      } else if (exact.length === 1 && notSold) {
        status = "MAPPING_CONFLICT";
        manualResolution = "The outlet is marked not sold but a menu item also carries this key. Review the record and explicitly reopen or remove the not-sold confirmation.";
      } else if (exact.length === 1 && exact[0]!.active !== false) {
        status = "MAPPED";
        manualResolution = "No action required; one active menu item is mapped to this key.";
        activeMappingsForKey += 1;
      } else if (exact.length === 1) {
        status = "INACTIVE_MAPPING";
        manualResolution = "Reactivate the intended menu item or explicitly resolve its mapping before activating the coupon.";
      } else if (notSold) {
        status = "CONFIRMED_NOT_SOLD";
        manualResolution = "No action required; the owner explicitly confirmed this product is not sold at this outlet.";
      } else {
        status = "MISSING_MAPPING";
        manualResolution = "Assign this exact globalProductKey to the equivalent menu item, or explicitly confirm that the product is not sold at this outlet.";
      }

      entries.push({
        globalProductKey: key,
        outletId,
        outletName: outlet.name,
        status,
        ...(details.length ? {
          menuItemIds: details.map((item) => item._id.toString()),
          menuItemNames: details.map((item) => item.name),
          currentKeys: details.map((item) => typeof item.globalProductKey === "string" ? item.globalProductKey : null),
        } : {}),
        candidateMenuItemIds: candidates.map((item) => item._id.toString()),
        remappableCandidateMenuItemIds: candidates
          .filter((item) => {
            try {
              const currentKey = normalizeGlobalProductKey(item.globalProductKey);
              return Boolean(currentKey && currentKey !== key);
            } catch {
              return false;
            }
          })
          .map((item) => item._id.toString()),
        manualResolution,
      });
    }
    activeMappingCountByKey.set(key, activeMappingsForKey);
  }

  // A selected/excluded key that is not mapped to any active menu item anywhere
  // is stale even if every outlet was later marked not-sold.
  for (const key of keys) {
    if ((activeMappingCountByKey.get(key) ?? 0) === 0) {
      entries.push({
        globalProductKey: key,
        outletId: "",
        outletName: "All active outlets",
        status: "STALE_TARGET_KEY",
        manualResolution: "The coupon targets a key that has no active mapped menu item in any active outlet. Restore one legitimate mapping or remove this key from coupon targeting after review.",
      });
    }
  }

  const issueStatuses = new Set<GlobalProductCoverageIssueStatus>([
    "MISSING_MAPPING",
    "KEY_MISMATCH",
    "AMBIGUOUS_MAPPING",
    "INACTIVE_MAPPING",
    "MAPPING_CONFLICT",
    "STALE_TARGET_KEY",
    "NO_ACTIVE_OUTLETS",
  ]);
  const issues = entries.filter((entry) => issueStatuses.has(entry.status as GlobalProductCoverageIssueStatus));
  return {
    code: String(code).trim().toUpperCase(),
    scope: "all_outlets",
    targetKeys: keys,
    checkedOutletCount: outlets.length,
    entries,
    issues,
  };
};

export const assertGlobalProductCoverageForActivation = async (
  code: string,
  selectedProductKeys: string[],
  excludedProductKeys: string[],
  selectedProductIds: unknown[] = [],
  excludedProductIds: unknown[] = [],
): Promise<void> => {
  const hasLegacyProductIds = selectedProductIds.length > 0 || excludedProductIds.length > 0;
  const hasStableProductKeys = selectedProductKeys.length > 0 || excludedProductKeys.length > 0;
  if (hasLegacyProductIds && !hasStableProductKeys) {
    throw new Error(`All Outlets coupon ${code} contains outlet-local product IDs without canonical global product keys; resolve its targeting before activation`);
  }
  const targetKeys = normalizeRequiredTargetKeys(code, [...selectedProductKeys, ...excludedProductKeys]);
  if (!targetKeys.length) return;
  const report = await getGlobalProductCoverageReport(code, targetKeys);
  if (report.issues.length) throw new GlobalProductMappingError(report);
};

/**
 * Order-time check scoped to the validated order outlet. It re-reads trusted
 * menu records and explicit not-sold confirmations; the client never supplies
 * a key. Any unresolved or ambiguous mapping fails closed.
 */
export const assertGlobalProductCoverageForOutlet = async (
  coupon: {
    code: string;
    selectedProductKeys?: string[];
    excludedProductKeys?: string[];
  },
  outletId: string | mongoose.Types.ObjectId,
  session?: mongoose.ClientSession,
): Promise<void> => {
  const keys = normalizeRequiredTargetKeys(coupon.code, [
    ...(coupon.selectedProductKeys ?? []),
    ...(coupon.excludedProductKeys ?? []),
  ]);
  if (!keys.length) return;

  const outletObjectId = typeof outletId === "string" ? new mongoose.Types.ObjectId(outletId) : outletId;
  const menuQuery = MenuItem.find({ outletId: outletObjectId }).select("_id name category globalProductKey active");
  const confirmationQuery = GlobalProductOutletCoverage.find({
    outletId: outletObjectId,
    globalProductKey: { $in: keys },
    status: "not_sold",
  }).select("globalProductKey");
  const remappedAwayQuery = GlobalProductMappingAudit.find({
    outletId: outletObjectId,
    previousGlobalProductKey: { $in: keys },
  }).select("menuItemId previousGlobalProductKey newGlobalProductKey");
  const activeOutletQuery = Outlet.find({ active: true }).select("_id");
  if (session) activeOutletQuery.session(session);
  const activeOutletRows = await activeOutletQuery;
  const activeMappingQuery = MenuItem.find({
    outletId: { $in: activeOutletRows.map((outlet) => outlet._id) },
    globalProductKey: { $in: keys },
    active: true,
  }).select("globalProductKey");
  if (session) {
    menuQuery.session(session);
    confirmationQuery.session(session);
    remappedAwayQuery.session(session);
    activeMappingQuery.session(session);
  }
  // Keep reads sequential when called inside an order transaction.
  const menuItems = await menuQuery;
  const confirmations = await confirmationQuery;
  const remappedAwayRecords = await remappedAwayQuery;
  const activeMappings = await activeMappingQuery;
  const confirmedNotSold = new Set(confirmations.map((entry) => entry.globalProductKey));

  for (const key of keys) {
    if (!activeMappings.some((item) => String(item.globalProductKey ?? "").trim().toLowerCase() === key)) {
      throw new Error(`Coupon ${coupon.code} targets stale global product key "${key}"; no active outlet menu item is mapped to it`);
    }

    const exact = menuItems.filter((item) => item.globalProductKey === key);
    const remappedAwayIds = new Set(remappedAwayRecords
      .filter((entry) => entry.previousGlobalProductKey === key && entry.newGlobalProductKey !== key)
      .map((entry) => entry.menuItemId.toString()));
    const candidates = menuItems.filter((item) =>
      safeInitialKey(item.name, item.category) === key &&
      item.globalProductKey !== key &&
      !remappedAwayIds.has(item._id.toString()),
    );
    if (exact.length > 1 || candidates.length > 1) {
      throw new Error(`Coupon ${coupon.code} cannot be validated: global product key "${key}" has ambiguous mappings at the selected outlet`);
    }
    if (exact.length === 1) {
      if (exact[0]!.active === false) {
        throw new Error(`Coupon ${coupon.code} cannot be validated: global product key "${key}" is mapped only to an inactive product at the selected outlet`);
      }
      if (confirmedNotSold.has(key)) {
        throw new Error(`Coupon ${coupon.code} cannot be validated: global product key "${key}" is both mapped and marked not sold at the selected outlet`);
      }
      if (candidates.length) {
        throw new Error(`Coupon ${coupon.code} cannot be validated: another menu item may be mismatched with global product key "${key}" at the selected outlet`);
      }
      continue;
    }
    if (candidates.length) {
      throw new Error(`Coupon ${coupon.code} cannot be validated: menu item "${candidates[0]!.name}" may require global product key "${key}" at the selected outlet`);
    }
    if (confirmedNotSold.has(key)) continue;
    throw new Error(`Coupon ${coupon.code} cannot be validated: global product key "${key}" has no verified mapping at the selected outlet. Map the equivalent product or confirm it is not sold.`);
  }
};

export const assertGlobalProductKeyNotConfirmedNotSold = async (
  outletId: mongoose.Types.ObjectId,
  globalProductKey: string,
): Promise<void> => {
  const id = coverageId(outletId, globalProductKey);
  const record = await GlobalProductOutletCoverage.findOne({ _id: id, status: "not_sold" }).select("_id").lean();
  if (record) {
    throw new Error(`Global product key "${globalProductKey}" is explicitly confirmed as not sold at this outlet. Reopen the mapping confirmation before assigning the key.`);
  }
};

export const confirmGlobalProductNotSold = async (input: {
  outletId: string;
  globalProductKey: string;
  reason: string;
  adminId: string;
}) => {
  if (!mongoose.isValidObjectId(input.outletId)) throw new Error("Valid outlet ID is required");
  const key = normalizeGlobalProductKey(input.globalProductKey);
  if (!key) throw new Error("Global product key is required");
  const reason = input.reason.trim();
  if (reason.length < 8 || reason.length > 500) throw new Error("Provide a reason between 8 and 500 characters");

  const outletId = new mongoose.Types.ObjectId(input.outletId);
  const outlet = await Outlet.findOne({ _id: outletId, active: true }).select("_id").lean();
  if (!outlet) throw new Error("An active outlet is required to confirm product coverage");
  const existingMenuItem = await MenuItem.findOne({ outletId, globalProductKey: key }).select("_id name active").lean();
  if (existingMenuItem) {
    throw new Error(`Cannot confirm not sold: menu item "${existingMenuItem.name}" already carries this global product key at the selected outlet`);
  }

  const now = new Date();
  const id = coverageId(outletId, key);
  return GlobalProductOutletCoverage.findOneAndUpdate(
    { _id: id },
    {
      $set: {
        outletId,
        globalProductKey: key,
        status: "not_sold",
        reason,
        confirmedBy: input.adminId,
        confirmedAt: now,
      },
      $push: { history: { action: "confirmed_not_sold", reason, adminId: input.adminId, at: now } },
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
  );
};

export const reopenGlobalProductCoverage = async (input: {
  outletId: string;
  globalProductKey: string;
  reason: string;
  adminId: string;
}) => {
  if (!mongoose.isValidObjectId(input.outletId)) throw new Error("Valid outlet ID is required");
  const key = normalizeGlobalProductKey(input.globalProductKey);
  if (!key) throw new Error("Global product key is required");
  const reason = input.reason.trim();
  if (reason.length < 8 || reason.length > 500) throw new Error("Provide a reason between 8 and 500 characters");
  const outletId = new mongoose.Types.ObjectId(input.outletId);
  const now = new Date();
  const id = coverageId(outletId, key);
  const reopened = await GlobalProductOutletCoverage.findOneAndUpdate(
    { _id: id, status: "not_sold" },
    {
      $set: {
        status: "review_required",
        reason,
        confirmedBy: input.adminId,
        confirmedAt: now,
      },
      $push: { history: { action: "reopened_for_mapping", reason, adminId: input.adminId, at: now } },
    },
    { new: true, runValidators: true },
  );
  if (!reopened) throw new Error("No active not-sold confirmation exists for this outlet/product key");
  return reopened;
};

/**
 * Explicit owner-only remapping. The existing per-outlet unique key index is a
 * prerequisite; without it the API refuses to change data rather than relying
 * on a race-prone application-only duplicate check. Menu update and audit row
 * commit together. Existing coupon documents and usage records are untouched.
 */
export const remapGlobalProductKey = async (input: {
  outletId: string;
  menuItemId: string;
  newGlobalProductKey: string;
  confirmPreviousKeyNotSold: boolean;
  reason: string;
  adminId: string;
}) => {
  if (!mongoose.isValidObjectId(input.outletId) || !mongoose.isValidObjectId(input.menuItemId)) {
    throw new Error("Valid outlet and menu item IDs are required");
  }
  const newKey = normalizeGlobalProductKey(input.newGlobalProductKey);
  if (!newKey) throw new Error("New global product key is required");
  const reason = input.reason.trim();
  if (reason.length < 8 || reason.length > 500) throw new Error("Provide a reason between 8 and 500 characters");
  if (input.confirmPreviousKeyNotSold !== true) {
    throw new Error("Explicitly confirm that the previous product key will no longer be sold at this outlet");
  }

  const indexes = await MenuItem.collection.indexes();
  const uniqueKeyIndex = indexes.find((index) => {
    const partial = index.partialFilterExpression as
      | { globalProductKey?: { $type?: unknown; $gt?: unknown } }
      | undefined;
    return index.name === "outlet_global_product_key_unique" &&
      index.unique === true &&
      index.key?.outletId === 1 &&
      index.key?.globalProductKey === 1 &&
      partial?.globalProductKey?.$type === "string" &&
      partial?.globalProductKey?.$gt === "";
  });
  if (!uniqueKeyIndex) {
    throw new Error("Safe product remapping requires the approved outlet_global_product_key_unique index. Run and review the Staging index dry-run first.");
  }

  const outletId = new mongoose.Types.ObjectId(input.outletId);
  const menuItemId = new mongoose.Types.ObjectId(input.menuItemId);
  const session = await mongoose.startSession();
  let result: InstanceType<typeof MenuItem> | null = null;
  try {
    await session.withTransaction(async () => {
      const outlet = await Outlet.findOne({ _id: outletId, active: true })
        .select("_id")
        .session(session)
        .lean();
      if (!outlet) throw new Error("An active outlet is required for global product remapping");

      const menuItem = await MenuItem.findOne({ _id: menuItemId, outletId }).session(session);
      if (!menuItem) throw new Error("Menu item was not found in the selected outlet");
      const previousKey = normalizeGlobalProductKey(menuItem.globalProductKey);
      if (!previousKey) {
        throw new Error("The menu item has no assigned key. Assign an initial key through the existing Menu Item editor instead of using remap.");
      }
      if (previousKey === newKey) throw new Error("The new global product key is the same as the existing key");

      const remappedAwayRecord = await GlobalProductMappingAudit.findOne({
        outletId,
        menuItemId,
        previousGlobalProductKey: newKey,
        newGlobalProductKey: { $ne: newKey },
      }).select("_id").session(session).lean();
      const remappedAwayIds = new Set(remappedAwayRecord ? [menuItemId.toString()] : []);
      if (!isGlobalProductRemapCandidate(menuItem, newKey, remappedAwayIds)) {
        throw new Error(
          `Selected MenuItem is not a current candidate for global product key "${newKey}" in the coverage report. Refresh coverage and select one of its identified candidates.`,
        );
      }

      const duplicate = await MenuItem.findOne({ outletId, globalProductKey: newKey, _id: { $ne: menuItemId } })
        .select("_id name")
        .session(session)
        .lean();
      if (duplicate) {
        throw new Error(`Global product key "${newKey}" is already assigned to another menu item in this outlet (${duplicate.name})`);
      }

      const newKeyConfirmation = await GlobalProductOutletCoverage.findOne({
        _id: coverageId(outletId, newKey),
        status: "not_sold",
      }).session(session).lean();
      if (newKeyConfirmation) {
        throw new Error(`Global product key "${newKey}" is confirmed as not sold at this outlet. Reopen that confirmation before remapping.`);
      }

      const otherOldKeyItem = await MenuItem.findOne({
        outletId,
        globalProductKey: previousKey,
        _id: { $ne: menuItemId },
      }).select("_id").session(session).lean();
      if (otherOldKeyItem) {
        throw new Error(`Another menu item still carries the previous key "${previousKey}". Resolve that duplicate before remapping.`);
      }

      const activeCouponsUsingPreviousKey = await CustomerCoupon.find({
        scope: "all_outlets",
        active: true,
        $or: [
          { selectedProductKeys: previousKey },
          { excludedProductKeys: previousKey },
        ],
      }).select("_id code").session(session).lean();
      if (activeCouponsUsingPreviousKey.length) {
        const activeOutlets = await Outlet.find({ active: true }).select("_id").session(session).lean();
        const otherActiveOutletIds = activeOutlets
          .map((entry) => entry._id)
          .filter((id) => id.toString() !== outletId.toString());
        const otherActiveMapping = otherActiveOutletIds.length
          ? await MenuItem.findOne({
              globalProductKey: previousKey,
              active: true,
              outletId: { $in: otherActiveOutletIds },
            }).select("_id").session(session).lean()
          : null;
        if (!otherActiveMapping) {
          const couponCodes = activeCouponsUsingPreviousKey.map((coupon) => coupon.code).join(", ");
          throw new Error(`Cannot remap the last active occurrence of "${previousKey}" while active All Outlets coupons target it (${couponCodes}). Review those coupon targets first.`);
        }
      }

      menuItem.globalProductKey = newKey;
      await menuItem.save({ session });

      const now = new Date();
      await GlobalProductMappingAudit.create([{
        menuItemId,
        outletId,
        menuItemName: menuItem.name,
        previousGlobalProductKey: previousKey,
        newGlobalProductKey: newKey,
        reason,
        adminId: input.adminId,
        createdAt: now,
      }], { session });

      await GlobalProductOutletCoverage.findOneAndUpdate(
        { _id: coverageId(outletId, previousKey) },
        {
          $set: {
            outletId,
            globalProductKey: previousKey,
            status: "not_sold",
            reason,
            confirmedBy: input.adminId,
            confirmedAt: now,
          },
          $push: { history: { action: "confirmed_not_sold", reason, adminId: input.adminId, at: now } },
        },
        { session, new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true },
      );
      result = menuItem;
    });
  } finally {
    await session.endSession();
  }
  if (!result) throw new Error("Global product key remapping did not complete");
  return result;
};
