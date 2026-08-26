import { MenuItem } from "../menu/menu.model.js";
import { AddOn } from "../menu/addon.model.js";
import { findApplicableOffer } from "../offers/offer.service.js";
import { Order } from "./order.model.js";


// ============================================================
// CREATE ORDER ITEM INPUT
// ============================================================

export interface CreateOrderItemInput {
  itemName: string;
  variant: string;
  quantity: number;

  addons?: {
    name: string;
    quantity?: number;
  }[];
}


// ============================================================
// CALCULATE ORDER
// ============================================================

export const calculateOrder = async (
  items: CreateOrderItemInput[],
  outletId: string
) => {
  if (
    !outletId ||
    !outletId.trim()
  ) {
    throw new Error(
      "Outlet is required"
    );
  }

  if (
    !Array.isArray(items) ||
    items.length === 0
  ) {
    throw new Error(
      "At least one item is required"
    );
  }

  const calculatedItems = [];

  let subtotal = 0;

  // ==========================================================
  // ITEMS
  // ==========================================================

  for (
    const inputItem
    of items
  ) {
    if (
      inputItem.quantity < 1
    ) {
      throw new Error(
        "Quantity must be at least 1"
      );
    }

    // --------------------------------------------------------
    // MENU ITEM - SAME OUTLET ONLY
    // --------------------------------------------------------

    const menuItem =
      await MenuItem.findOne({
        outletId,
        name: {
          $regex:
            `^${inputItem.itemName}$`,
          $options: "i",
        },
        active: true,
      });

    if (!menuItem) {
      throw new Error(
        `Menu item "${inputItem.itemName}" not found`
      );
    }

    // --------------------------------------------------------
    // VARIANT
    // --------------------------------------------------------

    const variant =
      menuItem.variants.find(
        (v) =>
          v.name.toLowerCase() ===
          inputItem.variant.toLowerCase()
      );

    if (!variant) {
      throw new Error(
        `Variant "${inputItem.variant}" not available for "${inputItem.itemName}"`
      );
    }

    // --------------------------------------------------------
    // ADDONS
    // --------------------------------------------------------

    const addons = [];

    let addonsTotal = 0;

    for (
      const inputAddon
      of inputItem.addons ?? []
    ) {
      // ------------------------------------------------------
      // ADDON - SAME OUTLET ONLY
      // ------------------------------------------------------

      const addon =
        await AddOn.findOne({
          outletId,
          name: {
            $regex:
              `^${inputAddon.name}$`,
            $options: "i",
          },
          active: true,
        });

      if (!addon) {
        throw new Error(
          `Add-on "${inputAddon.name}" not found`
        );
      }

      // ------------------------------------------------------
      // ADDON PRICE
      // ------------------------------------------------------

      const addonPrice =
        addon.prices[
          inputItem.variant as
            keyof typeof addon.prices
        ];

      if (
        addonPrice === undefined
      ) {
        throw new Error(
          `Add-on "${inputAddon.name}" is not available for variant "${inputItem.variant}"`
        );
      }

      const addonQuantity =
        inputAddon.quantity ?? 1;

      if (
        !Number.isInteger(
          addonQuantity
        ) ||
        addonQuantity < 1
      ) {
        throw new Error(
          `Invalid quantity for add-on "${inputAddon.name}"`
        );
      }

      const addonTotal =
        addonPrice *
        addonQuantity;

      addons.push({
        addonId:
          addon._id,

        name:
          addon.name,

        price:
          addonPrice,

        quantity:
          addonQuantity,
      });

      addonsTotal +=
        addonTotal;
    }

    // --------------------------------------------------------
    // ITEM TOTAL
    // --------------------------------------------------------

    const itemTotal =
      (
        variant.price +
        addonsTotal
      ) *
      inputItem.quantity;

    calculatedItems.push({
      itemId:
        menuItem._id,

      name:
        menuItem.name,

      variant:
        variant.name,

      quantity:
        inputItem.quantity,

      unitPrice:
        variant.price,

      addons,

      itemTotal,
    });

    subtotal +=
      itemTotal;
  }

  // ==========================================================
  // OFFER - SAME OUTLET ONLY
  // ==========================================================

  const applicableOffer =
    await findApplicableOffer(
      outletId,
      subtotal
    );

  const discount =
    applicableOffer
      ? applicableOffer.discount
      : 0;

  const total =
    subtotal - discount;

  // ==========================================================
  // RESULT
  // ==========================================================

  return {
    items:
      calculatedItems,

    subtotal,

    offer:
      applicableOffer
        ? {
            offerId:
              applicableOffer.offer._id,

            name:
              applicableOffer.offer.name,

            discountType:
              applicableOffer.offer
                .discountType,

            discountValue:
              applicableOffer.offer
                .discountValue,
          }
        : null,

    discount,

    total,
  };
};


// ============================================================
// CREATE ORDER
// ============================================================

export const createOrder = async (
  items: CreateOrderItemInput[],
  outletId: string
) => {
  if (
    !Array.isArray(items) ||
    items.length === 0
  ) {
    throw new Error(
      "At least one item is required"
    );
  }

  if (
    !outletId ||
    !outletId.trim()
  ) {
    throw new Error(
      "Outlet is required"
    );
  }

  const calculated =
    await calculateOrder(
      items,
      outletId
    );

  const orderId =
    `PWY-${Date.now()}`;

  const order =
    await Order.create({
      orderId,

      outletId,

      items:
        calculated.items,

      subtotal:
        calculated.subtotal,

      offer:
        calculated.offer
          ? {
              offerId:
                calculated.offer
                  .offerId,

              name:
                calculated.offer
                  .name,

              discountType:
                calculated.offer
                  .discountType,

              discountValue:
                calculated.offer
                  .discountValue,
            }
          : null,

      discount:
        calculated.discount,

      total:
        calculated.total,

      paymentMethod:
        "pending",

      paymentStatus:
        "pending",

      orderStatus:
        "pending",
    });

  return order;
};


// ============================================================
// GET ORDERS FOR ONE OUTLET
//
// PAID and CANCELLED orders are visible.
// Pending/unpaid orders remain available to payment/cancellation
// flows but are hidden from the admin list.
// ============================================================

export const getAllOrders = async (
  outletId: string
) => {
  if (
    !outletId ||
    !outletId.trim()
  ) {
    throw new Error(
      "Outlet is required"
    );
  }

  return await Order.find({
    outletId,

    $or: [
      {
        paymentStatus:
          "paid",
      },
      {
        orderStatus:
          "cancelled",
      },
    ],
  }).sort({
    createdAt: -1,
  });
};


// ============================================================
// ACCEPT / CLAIM ORDER
//
// Exactly one owner/manager can claim a paid + confirmed order.
// This is intentionally atomic at MongoDB level.
// ============================================================

export const acceptOrder = async (
  orderId: string,
  outletId: string,
  acceptedBy: string,
) => {
  if (!orderId?.trim()) {
    throw new Error("Order ID is required");
  }

  if (!outletId?.trim()) {
    throw new Error("Outlet is required");
  }

  if (!acceptedBy?.trim()) {
    throw new Error("Accepting user is required");
  }

  const order =
    await Order.findOneAndUpdate(
      {
        orderId: orderId.trim(),
        outletId: outletId.trim(),
        paymentStatus: "paid",
        orderStatus: "confirmed",
        $or: [
          { acceptedBy: { $exists: false } },
          { acceptedBy: null },
          { acceptedBy: "" },
        ],
      },
      {
        $set: {
          acceptedBy: acceptedBy.trim(),
          acceptedAt: new Date(),
          orderStatus: "preparing",
        },
      },
      {
        returnDocument: "after",
        runValidators: true,
      },
    );

  if (order) {
    return {
      accepted: true,
      order,
    };
  }

  const existing =
    await Order.findOne({
      orderId: orderId.trim(),
      outletId: outletId.trim(),
    }).select(
      "orderId outletId paymentStatus orderStatus acceptedBy acceptedAt",
    );

  if (!existing) {
    throw new Error(
      `Order "${orderId}" not found in this outlet`,
    );
  }

  if (
    existing.paymentStatus !== "paid"
  ) {
    throw new Error(
      "Only paid orders can be accepted",
    );
  }

  if (
    existing.orderStatus !== "confirmed"
  ) {
    return {
      accepted: false,
      order: existing,
      reason: "already_accepted",
    };
  }

  if (existing.acceptedBy) {
    return {
      accepted: false,
      order: existing,
      reason: "already_accepted",
    };
  }

  throw new Error(
    "Order could not be accepted",
  );
};

// ============================================================
// UPDATE ORDER STATUS
// ============================================================

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "ready"
  | "delivery"
  | "completed"
  | "cancelled";


export const updateOrderStatus =
  async (
    orderId: string,
    status: OrderStatus,
    outletId: string
  ) => {
    if (
      !outletId ||
      !outletId.trim()
    ) {
      throw new Error(
        "Outlet is required"
      );
    }

    const order =
      await Order.findOneAndUpdate(
        {
          orderId,
          outletId,
        },

        {
          $set: {
            orderStatus:
              status,
          },
        },

        {
          new: true,
          runValidators: true,
        }
      );

    if (!order) {
      throw new Error(
        `Order "${orderId}" not found in this outlet`
      );
    }

    return order;
  };


// ============================================================
// CANCEL CURRENT ORDER
//
// Only unpaid/pending orders can be cancelled.
// ============================================================

export const cancelUnpaidOrder =
  async (
    orderId: string,
    outletId: string
  ) => {
    if (!orderId) {
      throw new Error(
        "Order ID is required"
      );
    }

    if (
      !outletId ||
      !outletId.trim()
    ) {
      throw new Error(
        "Outlet is required"
      );
    }

    // --------------------------------------------------------
    // TRY TO CANCEL ONLY PENDING UNPAID ORDER
    // --------------------------------------------------------

    const order =
      await Order.findOneAndUpdate(
        {
          orderId,
          outletId,

          paymentStatus:
            "pending",

          orderStatus:
            "pending",
        },

        {
          $set: {
            orderStatus:
              "cancelled",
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

    // --------------------------------------------------------
    // FIND ORDER ONLY INSIDE SAME OUTLET
    // --------------------------------------------------------

    const existingOrder =
      await Order.findOne({
        orderId,
        outletId,
      });

    if (!existingOrder) {
      throw new Error(
        `Order "${orderId}" not found in this outlet`
      );
    }

    if (
      existingOrder.paymentStatus ===
      "paid"
    ) {
      throw new Error(
        "Paid orders cannot be cancelled"
      );
    }

    if (
      existingOrder.orderStatus ===
      "cancelled"
    ) {
      throw new Error(
        "Order is already cancelled"
      );
    }

    throw new Error(
      "Only pending unpaid orders can be cancelled"
    );
  };