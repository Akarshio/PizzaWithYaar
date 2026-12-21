import { Order } from "../orders/order.model.js";
import { ReviewNotificationJob } from "./reviewNotificationJob.model.js";

export const ensureReviewNotificationJob = async (orderObjectId: unknown): Promise<void> => {
  // Read the persisted post-transition order so simultaneous duplicate status
  // requests always use the first completedAt timestamp stored by MongoDB.
  const order = await Order.findById(orderObjectId)
    .select({
      orderId: 1,
      customerId: 1,
      outletId: 1,
      source: 1,
      orderStatus: 1,
      paymentMethod: 1,
      paymentStatus: 1,
      completedAt: 1,
      reviewNotificationPending: 1,
    })
    .lean();

  if (!order) return;

  const eligible =
    order.source === "customer_app" &&
    Boolean(order.customerId) &&
    Boolean(order.outletId) &&
    order.orderStatus === "completed" &&
    order.paymentStatus === "paid" &&
    (order.paymentMethod === "cash" || order.paymentMethod === "upi") &&
    Boolean(order.completedAt);

  const completedAt = order.completedAt;
  if (!eligible || !(completedAt instanceof Date) || !Number.isFinite(completedAt.getTime())) {
    // Do not leave an ineligible completion in the outbox forever.
    await Order.updateOne(
      { _id: order._id, reviewNotificationPending: true },
      { $set: { reviewNotificationPending: false } },
    );
    return;
  }

  const deliveredAt = new Date(completedAt.getTime());
  const dueAt = new Date(deliveredAt.getTime() + 5 * 60_000);
  try {
    await ReviewNotificationJob.updateOne(
      { orderObjectId: order._id },
      {
        $setOnInsert: {
          orderObjectId: order._id,
          orderId: order.orderId,
          customerId: order.customerId,
          outletId: order.outletId,
          deliveredAt,
          dueAt,
          status: "pending",
          attemptCount: 0,
          targetedDevices: 0,
          sent: 0,
          failed: 0,
          deactivated: 0,
          uncertain: 0,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    // A duplicate-key race means another status request already inserted the job.
    if (!(error && typeof error === "object" && "code" in error && Number((error as { code?: unknown }).code) === 11000)) {
      throw error;
    }
  }

  // Clear the durable order outbox marker only after the unique job exists.
  // If the process dies before this update, the scheduler will safely upsert
  // the same order job again and then clear the marker.
  await Order.updateOne(
    { _id: order._id, reviewNotificationPending: true },
    { $set: { reviewNotificationPending: false } },
  );
};

export const revalidateReviewOrder = async (job: {
  orderObjectId: unknown;
  customerId: unknown;
  outletId: unknown;
  deliveredAt: Date;
}) => {
  const order = await Order.findById(job.orderObjectId)
    .select({
      orderId: 1,
      source: 1,
      customerId: 1,
      outletId: 1,
      orderStatus: 1,
      paymentMethod: 1,
      paymentStatus: 1,
      completedAt: 1,
      cancelledAt: 1,
    })
    .lean();

  if (!order) return { eligible: false, reason: "Order no longer exists" };
  if (
    order.source !== "customer_app" ||
    String(order.customerId ?? "") !== String(job.customerId) ||
    String(order.outletId ?? "") !== String(job.outletId) ||
    order.orderStatus !== "completed" ||
    order.paymentStatus !== "paid" ||
    !(order.paymentMethod === "cash" || order.paymentMethod === "upi") ||
    order.cancelledAt ||
    !order.completedAt ||
    new Date(order.completedAt).getTime() !== new Date(job.deliveredAt).getTime()
  ) {
    return { eligible: false, reason: "Order no longer satisfies delivered and paid review eligibility" };
  }

  return { eligible: true, order };
};
