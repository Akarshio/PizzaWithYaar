import { Types, type QueryFilter } from "mongoose";
import { Order, type IOrder } from "./order.model.js";
import { Outlet } from "../outlets/outlet.model.js";
import { RestaurantDevice } from "../devices/device.model.js";
import { AlertOutbox } from "../order-alerts/alertOutbox.model.js";

const ORDER_LIST_PROJECTION = [
  "_id orderId outletId customerId customerPhone source fulfillmentType deliveryAddress",
  "items subtotal offer coupon phoneNumberOffer collectionPromotions discount deliveryCharge total",
  "paymentMethod paymentStatus orderStatus acceptedBy acceptedAt preparingAt completedAt cancelledAt cancellationReason",
  "createdAt updatedAt",
].join(" ");

const istDateKey = (value = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);

export const getIstDayRange = (dateKey = istDateKey()) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) {
    throw new Error("Date must use YYYY-MM-DD format");
  }
  const start = new Date(`${dateKey}T00:00:00+05:30`);
  if (Number.isNaN(start.getTime())) throw new Error("Invalid date");
  return {
    start,
    end: new Date(start.getTime() + 24 * 60 * 60 * 1000),
  };
};

export const getActiveOutletIdsForAdmin = async (
  role: "owner" | "manager",
  assignedOutletId?: string | null,
  requestedOutletId?: string | null,
): Promise<string[]> => {
  if (role === "manager") {
    if (!assignedOutletId) throw new Error("Manager is not assigned to an outlet");
    if (requestedOutletId && requestedOutletId !== assignedOutletId) {
      throw new Error("Manager cannot access another outlet");
    }
    const outlet = await Outlet.findOne({ _id: assignedOutletId, active: true }).select("_id").lean();
    if (!outlet) throw new Error("Assigned outlet is inactive or unavailable");
    return [String(outlet._id)];
  }

  if (requestedOutletId) {
    const outlet = await Outlet.findOne({ _id: requestedOutletId, active: true }).select("_id").lean();
    if (!outlet) throw new Error("Selected outlet is inactive or unavailable");
    return [String(outlet._id)];
  }

  const outlets = await Outlet.find({ active: true }).select("_id").lean();
  return outlets.map((outlet) => String(outlet._id));
};

export const getLiveOrders = async (outletIds: string[]) => {
  const ids = outletIds
    .filter((id) => Types.ObjectId.isValid(id))
    .map((id) => new Types.ObjectId(id));
  if (!ids.length) return [];

  const { start, end } = getIstDayRange();
  const todayCompleted: QueryFilter<IOrder> = {
    orderStatus: "completed",
    $or: [
      { completedAt: { $gte: start, $lt: end } },
      { completedAt: null, createdAt: { $gte: start, $lt: end } },
    ],
  };
  const todayCancelled: QueryFilter<IOrder> = {
    orderStatus: "cancelled",
    $or: [
      { cancelledAt: { $gte: start, $lt: end } },
      { cancelledAt: null, createdAt: { $gte: start, $lt: end } },
    ],
  };

  const liveOrdersFilter: QueryFilter<IOrder> = {
    outletId: { $in: ids },
    $or: [
      { orderStatus: { $in: ["confirmed", "preparing", "ready", "delivery"] } },
      {
        source: "customer_app",
        paymentMethod: "cash",
        paymentStatus: "pending",
        orderStatus: "pending",
      },
      todayCompleted,
      todayCancelled,
    ],
  };

  return Order.find(liveOrdersFilter)
    .select(ORDER_LIST_PROJECTION)
    .sort({ createdAt: -1, _id: -1 })
    .lean();
};


const PENDING_ALERT_PAGE_SIZE = 100;

type PendingAlertCursor =
  | { kind: "manager"; createdAt: string; id: string }
  | { kind: "owner"; dueAt: string; outboxId: string };

const encodePendingAlertCursor = (cursor: PendingAlertCursor): string =>
  Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");

const decodePendingAlertCursor = (value?: string): PendingAlertCursor | null => {
  if (!value) return null;
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as PendingAlertCursor;
    if (!parsed || typeof parsed !== "object") throw new Error("Invalid cursor");
    if (parsed.kind === "manager" && Types.ObjectId.isValid(parsed.id) && Number.isFinite(Date.parse(parsed.createdAt))) return parsed;
    if (parsed.kind === "owner" && Types.ObjectId.isValid(parsed.outboxId) && Number.isFinite(Date.parse(parsed.dueAt))) return parsed;
    throw new Error("Invalid cursor");
  } catch {
    throw new Error("Invalid pending-alert cursor");
  }
};

export interface PendingOrderAlertsPage {
  data: any[];
  count: number;
  pageSize: number;
  hasMore: boolean;
  nextCursor: string | null;
}

export const getPendingOrderAlertsForAdmin = async (
  admin: { id: string; role: "owner" | "manager"; outletId?: string | null },
  options: { cursor?: string | null; limit?: number } = {},
): Promise<PendingOrderAlertsPage> => {
  const requestedLimit = options.limit == null ? PENDING_ALERT_PAGE_SIZE : Number(options.limit);
  const limit = Number.isFinite(requestedLimit) && requestedLimit > 0
    ? Math.min(100, Math.max(1, Math.trunc(requestedLimit)))
    : PENDING_ALERT_PAGE_SIZE;
  const cursor = decodePendingAlertCursor(options.cursor ?? undefined);
  const emptyPage = (): PendingOrderAlertsPage => ({ data: [], count: 0, pageSize: limit, hasMore: false, nextCursor: null });

  if (admin.role === "manager") {
    if (!admin.outletId) throw new Error("Manager is not assigned to an outlet");
    if (cursor && cursor.kind !== "manager") throw new Error("Invalid manager pending-alert cursor");
    const active = await Outlet.findOne({ _id: admin.outletId, active: true }).select("_id").lean();
    if (!active) throw new Error("Assigned outlet is inactive or unavailable");

    const query: Record<string, any> = {
      outletId: active._id,
      source: "customer_app",
      acceptedBy: { $in: [null, ""] },
      acceptedAt: null,
      $or: [
        { paymentStatus: "paid", orderStatus: "confirmed" },
        { paymentMethod: "cash", paymentStatus: "pending", orderStatus: "pending" },
      ],
    };
    if (cursor?.kind === "manager") {
      const createdAt = new Date(cursor.createdAt);
      query.$and = [{
        $or: [
          { createdAt: { $lt: createdAt } },
          { createdAt, _id: { $lt: new Types.ObjectId(cursor.id) } },
        ],
      }];
    }

    const rows = await Order.find(query)
      .select(ORDER_LIST_PROJECTION)
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .lean();
    const hasMore = rows.length > limit;
    const data = rows.slice(0, limit);
    const last = data[data.length - 1] as any;
    return {
      data,
      count: data.length,
      pageSize: limit,
      hasMore,
      nextCursor: hasMore && last
        ? encodePendingAlertCursor({ kind: "manager", createdAt: new Date(last.createdAt).toISOString(), id: String(last._id) })
        : null,
    };
  }

  if (admin.role !== "owner") throw new Error("Unsupported admin role");
  if (cursor && cursor.kind !== "owner") throw new Error("Invalid owner pending-alert cursor");

  // Reconciliation is only useful on a registered active owner device. It is
  // deliberately not tied to prior FCM acceptance: failed/unsubmitted backup
  // rows must still recover through this authoritative API.
  const ownDevice = await RestaurantDevice.exists({ adminId: admin.id, active: true, role: "owner" });
  if (!ownDevice) return emptyPage();

  const activeOutlets = await Outlet.find({ active: true }).select("_id").lean();
  const activeIds = activeOutlets.map((outlet) => outlet._id);
  if (!activeIds.length) return emptyPage();

  const now = new Date();
  const outboxQuery: Record<string, any> = {
    event: "REMINDER_OWNER",
    dueAt: { $lte: now },
    // SENT/PARTIAL are still authoritative unresolved owner backups until the
    // order is terminal. FAILED covers complete FCM failure/no-device and
    // SKIPPED recovers legacy no-recipient/stale rows whose order is still
    // eligible. PENDING/LEASED cover unsent, retrying, or in-flight dispatch.
    status: { $in: ["PENDING", "LEASED", "SENT", "PARTIAL", "FAILED", "SKIPPED"] },
  };
  if (cursor?.kind === "owner") {
    const cursorDueAt = new Date(cursor.dueAt);
    outboxQuery.$or = [
      { dueAt: { $gt: cursorDueAt, $lte: now } },
      { dueAt: cursorDueAt, _id: { $gt: new Types.ObjectId(cursor.outboxId) } },
    ];
  }

  // One bounded database page only. The composite (dueAt, _id) cursor follows
  // alert_outbox_owner_reconciliation_idx and never accumulates all matches.
  const backupRows = await AlertOutbox.find(outboxQuery)
    .select("_id orderId dueAt")
    .sort({ dueAt: 1, _id: 1 })
    .limit(limit + 1)
    .lean();
  const hasMore = backupRows.length > limit;
  const pageRows = backupRows.slice(0, limit);
  if (!pageRows.length) return emptyPage();

  const candidateOrderIds = Array.from(new Map(
    pageRows.map((row: any) => [String(row.orderId), row.orderId as Types.ObjectId]),
  ).values());
  const orders = await Order.find({
    _id: { $in: candidateOrderIds },
    outletId: { $in: activeIds },
    source: "customer_app",
    acceptedBy: { $in: [null, ""] },
    acceptedAt: null,
    $or: [
      { paymentStatus: "paid", orderStatus: "confirmed" },
      { paymentMethod: "cash", paymentStatus: "pending", orderStatus: "pending" },
    ],
  }).select(ORDER_LIST_PROJECTION).lean();

  const byId = new Map(orders.map((order: any) => [String(order._id), order]));
  // Preserve the ordered outbox cursor sequence while omitting orders that
  // have since been accepted/cancelled/otherwise become ineligible.
  const data = pageRows
    .map((row: any) => byId.get(String(row.orderId)))
    .filter((order): order is NonNullable<typeof order> => Boolean(order));
  const last = pageRows[pageRows.length - 1] as any;
  return {
    data,
    count: data.length,
    pageSize: limit,
    hasMore,
    nextCursor: hasMore && last
      ? encodePendingAlertCursor({ kind: "owner", dueAt: new Date(last.dueAt).toISOString(), outboxId: String(last._id) })
      : null,
  };
};

type HistoryStatus = "completed" | "cancelled" | "all";
type StreamName = "completedEvent" | "completedFallback" | "cancelledEvent" | "cancelledFallback";
interface CursorPosition { ts: string; id: string }
type HistoryCursor = Partial<Record<StreamName, CursorPosition>>;

const encodeCursor = (value: HistoryCursor): string =>
  Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
const decodeCursor = (value?: string): HistoryCursor => {
  if (!value) return {};
  try {
    const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8")) as HistoryCursor;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    throw new Error("Invalid history cursor");
  }
};

const addCursorPredicate = (
  query: Record<string, unknown>,
  sortField: "completedAt" | "cancelledAt" | "createdAt",
  position?: CursorPosition,
) => {
  if (!position || !Types.ObjectId.isValid(position.id) || !Number.isFinite(Date.parse(position.ts))) return;
  const ts = new Date(position.ts);
  query.$or = [
    { [sortField]: { $lt: ts } },
    { [sortField]: ts, _id: { $lt: new Types.ObjectId(position.id) } },
  ];
};

const fetchHistoryStream = async (args: {
  name: StreamName;
  outletIds: string[];
  start: Date;
  end: Date;
  limit: number;
  position?: CursorPosition;
}) => {
  const isCompleted = args.name.startsWith("completed");
  const status = isCompleted ? "completed" : "cancelled";
  const eventField = isCompleted ? "completedAt" : "cancelledAt";
  const fallback = args.name.endsWith("Fallback");
  const sortField = fallback ? "createdAt" : eventField;
  const query: Record<string, unknown> = {
    outletId: { $in: args.outletIds.map((id) => new Types.ObjectId(id)) },
    orderStatus: status,
    [sortField]: { $gte: args.start, $lt: args.end },
  };
  if (fallback) query[eventField] = null;
  else query[eventField] = { $gte: args.start, $lt: args.end };
  addCursorPredicate(query, sortField, args.position);

  const rows = await Order.find(query)
    .select(ORDER_LIST_PROJECTION)
    .sort({ [sortField]: -1, _id: -1 })
    .limit(args.limit + 1)
    .lean();
  return rows.map((order: any) => ({
    ...order,
    historyEventAt: order[eventField] ?? order.createdAt,
    __historyStream: args.name,
  }));
};

export const getOrderHistory = async (args: {
  outletIds: string[];
  status: HistoryStatus;
  date: string;
  cursor?: string;
  limit?: number;
}) => {
  const { start, end } = getIstDayRange(args.date);
  const limit = Math.min(100, Math.max(1, Math.trunc(args.limit ?? 25)));
  const cursor = decodeCursor(args.cursor);
  const streams: StreamName[] = args.status === "completed"
    ? ["completedEvent", "completedFallback"]
    : args.status === "cancelled"
      ? ["cancelledEvent", "cancelledFallback"]
      : ["completedEvent", "completedFallback", "cancelledEvent", "cancelledFallback"];

  const batches = await Promise.all(streams.map(async (name) => ({
    name,
    rows: await fetchHistoryStream({
      name,
      outletIds: args.outletIds,
      start,
      end,
      limit,
      position: cursor[name],
    }),
  })));

  const merged = batches.flatMap((batch) => batch.rows).sort((a: any, b: any) => {
    const delta = new Date(b.historyEventAt).getTime() - new Date(a.historyEventAt).getTime();
    if (delta !== 0) return delta;
    return String(b._id).localeCompare(String(a._id));
  });

  const hasMore = merged.length > limit;
  const items = merged.slice(0, limit);
  const nextCursor: HistoryCursor = { ...cursor };
  for (const item of items as any[]) {
    const stream = item.__historyStream as StreamName;
    nextCursor[stream] = { ts: new Date(item.historyEventAt).toISOString(), id: String(item._id) };
    delete item.__historyStream;
  }

  return {
    items,
    pageSize: limit,
    hasMore,
    nextCursor: hasMore ? encodeCursor(nextCursor) : null,
  };
};

export const getAdminOrderSummary = async (outletIds: string[]) => {
  const ids = outletIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
  const { start, end } = getIstDayRange();
  if (!ids.length) return { todayOrders: 0, todayRevenue: 0, paidOrders: 0, pendingOrders: 0, liveOrders: 0, incomingOrders: 0 };

  const [todayRows, liveOrders, incomingOrders] = await Promise.all([
    Order.aggregate([
      { $match: { outletId: { $in: ids }, createdAt: { $gte: start, $lt: end }, orderStatus: { $ne: "cancelled" } } },
      { $group: {
        _id: null,
        todayOrders: { $sum: 1 },
        paidOrders: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] } },
        pendingOrders: { $sum: { $cond: [{ $eq: ["$orderStatus", "pending"] }, 1, 0] } },
        todayRevenue: { $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, "$total", 0] } },
      } },
    ]),
    Order.countDocuments({ outletId: { $in: ids }, orderStatus: { $in: ["confirmed", "preparing", "ready", "delivery"] } }),
    Order.countDocuments({ outletId: { $in: ids }, source: "customer_app", paymentMethod: "cash", paymentStatus: "pending", orderStatus: "pending" }),
  ]);
  return {
    todayOrders: Number(todayRows[0]?.todayOrders ?? 0),
    todayRevenue: Number(todayRows[0]?.todayRevenue ?? 0),
    paidOrders: Number(todayRows[0]?.paidOrders ?? 0),
    pendingOrders: Number(todayRows[0]?.pendingOrders ?? 0),
    liveOrders,
    incomingOrders,
  };
};
