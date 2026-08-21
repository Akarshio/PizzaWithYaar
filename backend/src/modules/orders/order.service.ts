import { MenuItem } from "../menu/menu.model.js";
import { AddOn } from "../menu/addon.model.js";
import { findApplicableOffer } from "../offers/offer.service.js";
import { Order } from "./order.model.js";


 export interface CreateOrderItemInput {
  itemName: string;
  variant: string;
  quantity: number;

  addons?: {
    name: string;
    quantity?: number;
  }[];
}

export const calculateOrder = async (
  items: CreateOrderItemInput[]
) => {
  const calculatedItems = [];

  let subtotal = 0;

  for (const inputItem of items) {
    if (inputItem.quantity < 1) {
      throw new Error("Quantity must be at least 1");
    }

    const menuItem = await MenuItem.findOne({
      name: {
        $regex: `^${inputItem.itemName}$`,
        $options: "i",
      },
      active: true,
    });

    if (!menuItem) {
      throw new Error(
        `Menu item "${inputItem.itemName}" not found`
      );
    }

    const variant = menuItem.variants.find(
      (v) =>
        v.name.toLowerCase() ===
        inputItem.variant.toLowerCase()
    );

    if (!variant) {
      throw new Error(
        `Variant "${inputItem.variant}" not available for "${inputItem.itemName}"`
      );
    }

    const addons = [];
    let addonsTotal = 0;

    for (const inputAddon of inputItem.addons ?? []) {
      const addon = await AddOn.findOne({
        name: {
          $regex: `^${inputAddon.name}$`,
          $options: "i",
        },
        active: true,
      });

      if (!addon) {
        throw new Error(
          `Add-on "${inputAddon.name}" not found`
        );
      }

      const addonPrice =
        addon.prices[
          inputItem.variant as keyof typeof addon.prices
        ];

      if (addonPrice === undefined) {
        throw new Error(
          `Add-on "${inputAddon.name}" is not available for variant "${inputItem.variant}"`
        );
      }

      const addonQuantity = inputAddon.quantity ?? 1;

      const addonTotal =
        addonPrice * addonQuantity;

      addons.push({
        addonId: addon._id,
        name: addon.name,
        price: addonPrice,
        quantity: addonQuantity,
      });

      addonsTotal += addonTotal;
    }

    const itemTotal =
      (variant.price + addonsTotal) *
      inputItem.quantity;

    calculatedItems.push({
      itemId: menuItem._id,
      name: menuItem.name,
      variant: variant.name,
      quantity: inputItem.quantity,

      unitPrice: variant.price,

      addons,

      itemTotal,
    });

    subtotal += itemTotal;
  }

  const applicableOffer = await findApplicableOffer(
  subtotal
);

const discount = applicableOffer
  ? applicableOffer.discount
  : 0;

const total = subtotal - discount;

return {
  items: calculatedItems,

  subtotal,

  offer: applicableOffer
    ? {
        offerId: applicableOffer.offer._id,
        name: applicableOffer.offer.name,
        discountType:
          applicableOffer.offer.discountType,
        discountValue:
          applicableOffer.offer.discountValue,
      }
    : null,

  discount,

  total,
};


};

export const createOrder = async (
  items: CreateOrderItemInput[]
) => {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("At least one item is required");
  }

  const calculated = await calculateOrder(items);

  const orderId = `PWY-${Date.now()}`;

  const order = await Order.create({
    orderId,

    items: calculated.items,

    subtotal: calculated.subtotal,

    offer: calculated.offer
      ? {
          offerId: calculated.offer.offerId,
          name: calculated.offer.name,
          discountType: calculated.offer.discountType,
          discountValue: calculated.offer.discountValue,
        }
      : null,

    discount: calculated.discount,

    total: calculated.total,

    paymentMethod: "pending",
    paymentStatus: "pending",
    orderStatus: "pending",
  });

  return order;
};

export const getAllOrders = async () => {
  // Admin visibility:
  // - PAID orders are visible.
  // - CANCELLED orders are visible so the admin can see cancellations.
  // - Unpaid/pending orders remain in the database for the payment
  //   and cancellation flows, but are hidden from the Admin order list.
  //
  // No alert logic is implemented here.
  return await Order.find({
    $or: [
      { paymentStatus: "paid" },
      { orderStatus: "cancelled" },
    ],
  }).sort({ createdAt: -1 });
};

// ============================================================
// UPDATE ORDER STATUS
// ============================================================

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "completed"
  | "cancelled";

export const updateOrderStatus = async (
  orderId: string,
  status: OrderStatus
) => {
  const order =
    await Order.findOneAndUpdate(
      { orderId },
      {
        $set: {
          orderStatus: status,
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

  if (!order) {
    throw new Error(
      `Order "${orderId}" not found`
    );
  }

  return order;
};

// ============================================================
// CANCEL CURRENT ORDER
//
// Only unpaid/pending orders can be cancelled. The payment status
// is part of the update predicate so a paid order cannot be
// cancelled even if payment confirmation races with cancellation.
// ============================================================

export const cancelUnpaidOrder = async (
  orderId: string
) => {
  if (!orderId) {
    throw new Error("Order ID is required");
  }

  const order =
    await Order.findOneAndUpdate(
      {
        orderId,
        paymentStatus: "pending",
        orderStatus: "pending",
      },
      {
        $set: {
          orderStatus: "cancelled",
        },
      },
      {
        new: true,
        runValidators: true,
      }
    );

  if (order) {
    return order;
  }

  const existingOrder =
    await Order.findOne({ orderId });

  if (!existingOrder) {
    throw new Error(
      `Order "${orderId}" not found`
    );
  }

  if (existingOrder.paymentStatus === "paid") {
    throw new Error(
      "Paid orders cannot be cancelled"
    );
  }

  if (existingOrder.orderStatus === "cancelled") {
    throw new Error(
      "Order is already cancelled"
    );
  }

  throw new Error(
    "Only pending unpaid orders can be cancelled"
  );
};
