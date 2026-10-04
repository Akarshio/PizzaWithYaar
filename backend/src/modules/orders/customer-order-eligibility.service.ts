import mongoose from "mongoose";
import { Order } from "./order.model.js";

/**
 * A customer_app order counts as a real customer order when it is a COD order
 * or a UPI order that actually reached paid status. Failed/unresolved/expired
 * UPI attempts are deliberately excluded. Paid UPI orders continue to count
 * even if the order is later cancelled/refunded.
 */
export const actualCustomerOrderQuery = (
  customerId: string | mongoose.Types.ObjectId,
  excludedOrderId?: string | mongoose.Types.ObjectId,
) => {
  const filter: Record<string, unknown> = {
    customerId: customerId instanceof mongoose.Types.ObjectId
      ? customerId
      : new mongoose.Types.ObjectId(customerId),
    source: "customer_app",
    $or: [
      { paymentMethod: { $ne: "upi" } },
      { paymentMethod: "upi", paymentStatus: "paid" },
    ],
  };

  if (excludedOrderId) {
    filter._id = {
      $ne:
        excludedOrderId instanceof mongoose.Types.ObjectId
          ? excludedOrderId
          : new mongoose.Types.ObjectId(excludedOrderId),
    };
  }

  return filter;
};

export const hasActualCustomerOrder = async (
  customerId: string | mongoose.Types.ObjectId,
  excludedOrderId?: string | mongoose.Types.ObjectId,
  session?: mongoose.ClientSession,
): Promise<boolean> => {
  const query = Order.exists(
    actualCustomerOrderQuery(customerId, excludedOrderId),
  );
  if (session) query.session(session);
  return Boolean(await query);
};

export const getActualCustomerOrderCount = async (
  customerId: string | mongoose.Types.ObjectId,
  session?: mongoose.ClientSession,
): Promise<number> => {
  const query = Order.countDocuments(
    actualCustomerOrderQuery(customerId),
  );
  if (session) query.session(session);
  return query;
};
