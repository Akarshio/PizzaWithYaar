import mongoose, { type PipelineStage } from "mongoose";
import { getFirebaseMessaging } from "../../config/firebaseAdmin.js";
import { CustomerDevice } from "../customers/customerDevice.model.js";
import Customer from "../customers/customer.model.js";
import { Outlet } from "../outlets/outlet.model.js";
import { Order } from "../orders/order.model.js";
import {
  assertManualPushBannerAsset,
  publicUrlForKey,
} from "../app-config/r2.service.js";
import { actualOrderMatch } from "../phone-number-offers/phone-number-offer.push-audience.js";

export type ManualPushAudience =
  | "all_outlet_customers"
  | "first_time_buyers"
  | "repeat_customers"
  | "frequent_customers"
  | "high_value_customers"
  | "recent_customers"
  | "lapsed_customers";

export interface ManualPushAudienceInput {
  allOutlets: boolean;
  outletId?: string;
  audience: ManualPushAudience;
  recentDays?: 7 | 15 | 30;
  lapsedDays?: 30 | 60 | 90;
}

export interface ManualPushContentInput extends ManualPushAudienceInput {
  title: string;
  body: string;
  bannerAssetKey?: string | null;
}

interface OutletScope {
  allOutlets: boolean;
  outletIds: mongoose.Types.ObjectId[];
  outletNames: string[];
}

interface AudienceResolution extends OutletScope {
  customerIds: mongoose.Types.ObjectId[];
  activeDeviceCount: number;
  tokens: string[];
}

interface CustomerOrderAggregate {
  _id: mongoose.Types.ObjectId;
  orderCount: number;
  lifetimeSpend: number;
  lastOrderAt?: Date;
}

const HIGH_VALUE_MINIMUM_LIFETIME_SPEND = 1000;
const FCM_BATCH_SIZE = 500;
const INVALID_FCM_TOKEN_CODES = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

const validateDays = (
  value: unknown,
  allowed: readonly number[],
  fallback: number,
  label: string,
): number => {
  const parsed = Number(value ?? fallback);
  if (!allowed.includes(parsed)) {
    throw new Error(`${label} must be one of ${allowed.join(", ")} days`);
  }
  return parsed;
};

const resolveOutletScope = async (
  input: ManualPushAudienceInput,
): Promise<OutletScope> => {
  if (input.allOutlets === true) {
    const outlets = await Outlet.find({ active: true })
      .select({ _id: 1, name: 1, code: 1 })
      .sort({ code: 1 })
      .lean();

    if (outlets.length === 0) {
      throw new Error("No active outlets are available for this push");
    }

    return {
      allOutlets: true,
      outletIds: outlets.map((outlet) => outlet._id as mongoose.Types.ObjectId),
      outletNames: outlets.map((outlet) => `${outlet.code} — ${outlet.name}`),
    };
  }

  const outletId = String(input.outletId ?? "").trim();
  if (!mongoose.isValidObjectId(outletId)) {
    throw new Error("Select a valid outlet");
  }

  const outlet = await Outlet.findOne({
    _id: new mongoose.Types.ObjectId(outletId),
    active: true,
  })
    .select({ _id: 1, name: 1, code: 1 })
    .lean();

  if (!outlet) {
    throw new Error("The selected outlet is unavailable or inactive");
  }

  return {
    allOutlets: false,
    outletIds: [outlet._id as mongoose.Types.ObjectId],
    outletNames: [`${outlet.code} — ${outlet.name}`],
  };
};

const buildAudiencePipeline = (
  outletIds: mongoose.Types.ObjectId[],
  input: ManualPushAudienceInput,
  now = new Date(),
): PipelineStage[] => {
  const match = {
    $and: [
      actualOrderMatch,
      { orderStatus: { $ne: "cancelled" } },
      { outletId: { $in: outletIds } },
    ],
  };

  const pipeline: PipelineStage[] = [
    { $match: match },
    {
      $group: {
        _id: "$customerId",
        orderCount: { $sum: 1 },
        lifetimeSpend: { $sum: { $ifNull: ["$total", 0] } },
        lastOrderAt: { $max: "$createdAt" },
      },
    },
  ];

  switch (input.audience) {
    case "all_outlet_customers":
      break;
    case "first_time_buyers":
      pipeline.push({ $match: { orderCount: 1 } });
      break;
    case "repeat_customers":
      pipeline.push({ $match: { orderCount: { $gte: 2 } } });
      break;
    case "frequent_customers":
      pipeline.push({ $match: { orderCount: { $gte: 3 } } });
      break;
    case "high_value_customers":
      pipeline.push({
        $match: {
          lifetimeSpend: { $gte: HIGH_VALUE_MINIMUM_LIFETIME_SPEND },
        },
      });
      break;
    case "recent_customers": {
      const days = validateDays(input.recentDays, [7, 15, 30], 7, "Recent customer period");
      const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
      pipeline.push({ $match: { lastOrderAt: { $gte: since } } });
      break;
    }
    case "lapsed_customers": {
      const days = validateDays(input.lapsedDays, [30, 60, 90], 30, "Lapsed customer period");
      const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
      pipeline.push({ $match: { lastOrderAt: { $lt: since } } });
      break;
    }
    default:
      throw new Error("Select a valid customer audience");
  }

  return pipeline;
};

const resolveAudience = async (
  input: ManualPushAudienceInput,
): Promise<AudienceResolution> => {
  const outletScope = await resolveOutletScope(input);
  const aggregateRows = await Order.aggregate<CustomerOrderAggregate>(
    buildAudiencePipeline(outletScope.outletIds, input),
  ).allowDiskUse(true);

  const orderedCustomerIds = aggregateRows
    .map((row) => row._id)
    .filter((id): id is mongoose.Types.ObjectId => Boolean(id));

  if (orderedCustomerIds.length === 0) {
    return {
      ...outletScope,
      customerIds: [],
      activeDeviceCount: 0,
      tokens: [],
    };
  }

  const activeCustomers = await Customer.find({
    _id: { $in: orderedCustomerIds },
    active: true,
  })
    .select({ _id: 1 })
    .lean();
  const customerIds = activeCustomers.map(
    (customer) => customer._id as mongoose.Types.ObjectId,
  );

  if (customerIds.length === 0) {
    return {
      ...outletScope,
      customerIds: [],
      activeDeviceCount: 0,
      tokens: [],
    };
  }

  const devices = await CustomerDevice.find({
    customerId: { $in: customerIds },
    active: true,
    token: { $type: "string", $ne: "" },
  })
    .select({ token: 1 })
    .lean();

  const tokens = Array.from(new Set(
    devices
      .map((device) => String(device.token ?? "").trim())
      .filter(Boolean),
  ));

  return {
    ...outletScope,
    customerIds,
    activeDeviceCount: devices.length,
    tokens,
  };
};

export const previewManualPushAudience = async (
  input: ManualPushAudienceInput,
) => {
  const resolved = await resolveAudience(input);
  return {
    scope: resolved.allOutlets ? "all_outlets" : "specific_outlet",
    allOutlets: resolved.allOutlets,
    outlets: resolved.outletNames,
    eligibleCustomers: resolved.customerIds.length,
    activeFcmDevices: resolved.activeDeviceCount,
    uniqueFcmTokens: resolved.tokens.length,
  };
};

const validateBannerUrl = async (
  assetKey?: string | null,
): Promise<string | undefined> => {
  const key = String(assetKey ?? "").trim();
  if (!key) return undefined;

  await assertManualPushBannerAsset(key);
  return publicUrlForKey(key);
};

export const sendManualPush = async (
  input: ManualPushContentInput,
) => {
  const title = String(input.title ?? "").trim();
  const body = String(input.body ?? "").trim();
  if (!title || title.length > 80) {
    throw new Error("Notification title is required and must be at most 80 characters");
  }
  if (!body || body.length > 240) {
    throw new Error("Notification message is required and must be at most 240 characters");
  }

  // This is deliberately the same resolver used for the preview endpoint.
  // Customer IDs and FCM tokens are always derived on the server.
  const resolved = await resolveAudience(input);
  const imageUrl = await validateBannerUrl(input.bannerAssetKey);

  if (resolved.tokens.length === 0) {
    return {
      scope: resolved.allOutlets ? "all_outlets" : "specific_outlet",
      outlets: resolved.outletNames,
      eligibleCustomers: resolved.customerIds.length,
      activeFcmDevices: resolved.activeDeviceCount,
      targeted: 0,
      accepted: 0,
      sent: 0,
      failed: 0,
      deactivated: 0,
    };
  }

  const messaging = getFirebaseMessaging();
  let accepted = 0;
  let failed = 0;
  const invalidTokens: string[] = [];

  for (let index = 0; index < resolved.tokens.length; index += FCM_BATCH_SIZE) {
    const tokenBatch = resolved.tokens.slice(index, index + FCM_BATCH_SIZE);
    try {
      const result = await messaging.sendEachForMulticast({
        tokens: tokenBatch,
        notification: {
          title,
          body,
          ...(imageUrl ? { imageUrl } : {}),
        },
        android: {
          priority: "high",
          notification: {
            icon: "ic_stat_pwy_notification",
            ...(imageUrl ? { imageUrl } : {}),
          },
        },
        data: {
          type: "CUSTOM_PUSH",
          ...(imageUrl ? { imageUrl } : {}),
        },
      });

      accepted += result.successCount;
      failed += result.failureCount;
      result.responses.forEach((item, tokenIndex) => {
        const code = item.error?.code;
        if (code && INVALID_FCM_TOKEN_CODES.has(code)) {
          invalidTokens.push(tokenBatch[tokenIndex]);
        }
      });
    } catch (error) {
      failed += tokenBatch.length;
      console.error("Manual push FCM batch failed", {
        batchStart: index,
        batchSize: tokenBatch.length,
        error,
      });
    }
  }

  let deactivated = 0;
  if (invalidTokens.length > 0) {
    const updateResult = await CustomerDevice.updateMany(
      { token: { $in: [...new Set(invalidTokens)] }, active: true },
      { $set: { active: false, lastSeenAt: new Date() } },
    );
    deactivated = updateResult.modifiedCount;
  }

  return {
    scope: resolved.allOutlets ? "all_outlets" : "specific_outlet",
    outlets: resolved.outletNames,
    eligibleCustomers: resolved.customerIds.length,
    activeFcmDevices: resolved.activeDeviceCount,
    targeted: resolved.tokens.length,
    accepted,
    sent: accepted,
    failed,
    deactivated,
  };
};
