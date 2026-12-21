import mongoose from "mongoose";

import { sendCustomerOrderPush } from "../customers/customerOrderPush.service.js";
import { observeCustomerOrderFulfillment } from "../analytics/analytics.service.js";
import { observeKitchenOrderLifecycle } from "../analytics/kitchenEfficiency.service.js";
import { ensureReviewNotificationJob } from "../manual-push/reviewNotification.service.js";

import {
  Order,
} from "../orders/order.model.js";

import {
  Payment,
} from "./payment.model.js";


// ============================================================
// CUSTOMER COD - MARK CASH COLLECTED
//
// IMPORTANT:
// This flow is completely isolated from the existing PwyAgent
// payment/session/receipt flow.
//
// Customer COD lifecycle:
//
//   pending payment
//        ↓
//   order out for delivery
//        ↓
//   cash collected
//        ↓
//   payment = paid
//        ↓
//   order = completed
//
// Payment record is NEVER deleted.
// ============================================================

export const markCustomerCodAsPaid =
  async (
    orderReference: string,
    outletId: string,
  ) => {
    const cleanOrderReference =
      String(
        orderReference ?? "",
      ).trim();

    const cleanOutletId =
      String(
        outletId ?? "",
      ).trim();

    if (!cleanOrderReference) {
      throw new Error(
        "Order ID is required",
      );
    }

    if (!cleanOutletId) {
      throw new Error(
        "Outlet is required",
      );
    }

    const session =
      await mongoose.startSession();

    try {
      const result =
        await session.withTransaction(
          async () => {
            // ==================================================
            // FIND CUSTOMER COD ORDER
            // ==================================================

            const order =
              await Order.findOne({
                orderId:
                  cleanOrderReference,

                outletId:
                  cleanOutletId,

                source:
                  "customer_app",

                paymentMethod:
                  "cash",
              }).session(
                session,
              );

            if (!order) {
              throw new Error(
                "Customer COD order not found",
              );
            }

            // ==================================================
            // ALREADY PAID
            // ==================================================

            if (
              order.paymentStatus ===
              "paid"
            ) {
              const paidPayment =
                await Payment.findOne({
                  orderReference:
                    order.orderId,

                  outletId:
                    cleanOutletId,

                  method:
                    "cash",

                  status:
                    "paid",
                })
                  .sort({
                    createdAt:
                      -1,
                  })
                  .session(
                    session,
                  );

              if (!paidPayment) {
                throw new Error(
                  "Customer COD payment record not found",
                );
              }

              /*
               * Defensive integrity check.
               */
              if (
                String(
                  paidPayment.orderId,
                ) !==
                String(
                  order._id,
                )
              ) {
                throw new Error(
                  "Customer COD payment belongs to a different order",
                );
              }

              return {
                order,
                payment:
                  paidPayment,
                alreadyPaid:
                  true,
              };
            }

            // ==================================================
            // ORDER MUST BE OUT FOR DELIVERY
            // ==================================================

            if (
              order.orderStatus !==
              "delivery"
            ) {
              throw new Error(
                "Customer COD payment can only be collected for an order that is out for delivery",
              );
            }

            // ==================================================
            // ORDER PAYMENT MUST STILL BE PENDING
            // ==================================================

            if (
              order.paymentStatus !==
              "pending"
            ) {
              throw new Error(
                "Customer COD payment is not pending",
              );
            }

            // ==================================================
            // FIND PENDING PAYMENT
            //
            // IMPORTANT:
            //
            // orderReference is the public/business order
            // identifier and is the reliable association here.
            //
            // We still validate payment.orderId below.
            // ==================================================

            const payment =
              await Payment.findOne({
                orderReference:
                  order.orderId,

                outletId:
                  cleanOutletId,

                method:
                  "cash",

                status:
                  "pending",
              })
                .sort({
                  createdAt:
                    -1,
                })
                .session(
                  session,
                );

            if (!payment) {
              /*
               * Extra diagnostics so future debugging immediately
               * shows whether a payment exists with another status.
               */

              const anyPayment =
                await Payment.findOne({
                  orderReference:
                    order.orderId,

                  outletId:
                    cleanOutletId,

                  method:
                    "cash",
                })
                  .sort({
                    createdAt:
                      -1,
                  })
                  .session(
                    session,
                  );

              if (
                anyPayment
              ) {
                console.error(
                  "[CUSTOMER COD] PAYMENT EXISTS BUT IS NOT PENDING",
                  {
                    orderReference:
                      order.orderId,

                    orderPaymentStatus:
                      order.paymentStatus,

                    paymentId:
                      anyPayment._id?.toString(),

                    paymentOrderId:
                      anyPayment.orderId?.toString(),

                    paymentStatus:
                      anyPayment.status,

                    paymentMethod:
                      anyPayment.method,

                    paymentAmount:
                      anyPayment.amount,

                    orderAmount:
                      order.total,
                  },
                );
              } else {
                console.error(
                  "[CUSTOMER COD] NO PAYMENT RECORD FOUND",
                  {
                    orderReference:
                      order.orderId,

                    orderMongoId:
                      order._id?.toString(),

                    outletId:
                      cleanOutletId,
                  },
                );
              }

              throw new Error(
                "Pending customer COD payment not found",
              );
            }

            // ==================================================
            // PAYMENT ↔ ORDER INTEGRITY CHECK
            // ==================================================

            if (
              String(
                payment.orderId,
              ) !==
              String(
                order._id,
              )
            ) {
              throw new Error(
                "Customer COD payment belongs to a different order",
              );
            }

            // ==================================================
            // AMOUNT CHECK
            // ==================================================

            if (
              Number(
                payment.amount,
              ) !==
              Number(
                order.total,
              )
            ) {
              throw new Error(
                "Payment amount does not match order total",
              );
            }

            // ==================================================
            // MARK PAYMENT PAID
            // ==================================================

            payment.status =
              "paid";

            payment.paidAt =
              new Date();

            await payment.save({
              session,
            });

            // ==================================================
            // COMPLETE ORDER
            // ==================================================

            order.paymentStatus =
              "paid";

            order.orderStatus =
              "completed";

            if (!order.completedAt) {
              order.completedAt = new Date();
            }
            if (order.source === "customer_app") {
              order.reviewNotificationPending = true;
            }

            await order.save({
              session,
            });

            console.log(
              "[CUSTOMER COD] CASH COLLECTED",
              {
                orderId:
                  order.orderId,

                paymentId:
                  payment._id?.toString(),

                amount:
                  payment.amount,
              },
            );

            return {
              order,
              payment,
              alreadyPaid:
                false,
            };
          },
        );

      // Queue a review reminder only after the successful COD transaction
      // has committed. A duplicate payment request remains protected by the
      // order-level unique review-job key.
      if (!result.alreadyPaid) {
        try {
          await ensureReviewNotificationJob(result.order._id);
        } catch (reviewQueueError) {
          console.error("[REVIEW_PUSH] Failed to queue reminder after transactional COD collection", result.order.orderId, reviewQueueError);
        }
      }

      // Analytics observes only after the COD transaction has committed.
      // Observer failures are swallowed internally and never roll back cash collection.
      void observeCustomerOrderFulfillment(result.order);
      if (!result.alreadyPaid) {
        void observeKitchenOrderLifecycle(
          result.order,
          "customer_handover",
          result.payment?.paidAt ?? result.order.completedAt,
          {
            action: "cash_collect",
            previousStatus: "delivery",
            newStatus: "completed",
          },
        );
      }

      // Customer order notification: send only after the COD transaction
      // has successfully committed.
      if (!result.alreadyPaid && result.order.customerId) {
        await sendCustomerOrderPush(
          result.order.customerId,
          result.order.orderId,
          "completed",
        );
      }

      return result;
    } finally {
      await session.endSession();
    }
  };