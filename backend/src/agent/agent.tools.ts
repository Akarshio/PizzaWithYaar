import {
  getItemPrice,
  getAllMenuItems,
} from "../modules/menu/menu.service.js";

import {
  getSession,
  getSessionById,
  updateSessionCart,
  getOrCreateActiveSession,
} from "./agentSession.service.js";

import {
  calculateOrder,
  createOrder,
} from "../modules/orders/order.service.js";

import {
  createPayment,
  getPaymentByOrder,
  markPaymentAsPaid,
} from "../modules/payments/payment.service.js";

import {
  getActiveOffers,
} from "../modules/offers/offer.service.js";


// ============================================================
// MANAGER VOICE AUTHORIZATION
// ============================================================

const MANAGER_VOICE_PIN =
  process.env.MANAGER_VOICE_PIN;

const verifyManagerPin = (
  managerPin: string
) => {

  if (!MANAGER_VOICE_PIN) {
    throw new Error(
      "Manager voice authorization is not configured"
    );
  }

  if (
    managerPin !==
    MANAGER_VOICE_PIN
  ) {
    throw new Error(
      "Manager authorization failed"
    );
  }
};


// ============================================================
// GET ITEM PRICE
// ============================================================

export const getItemPriceTool = async (
  itemName: string,
  variant: string
) => {

  const price =
    await getItemPrice(
      itemName,
      variant
    );

  return {
    success: true,

    itemName,

    variant,

    price,
  };
};


// ============================================================
// GET MENU
// ============================================================

export const getMenuTool = async () => {

  const menu =
    await getAllMenuItems();

  return {
    success: true,

    menu: menu.map(
      (item) => ({
        id: item._id,
        name: item.name,
        category: item.category,
        description:
          item.description ??
          null,
        variants:
          item.variants,
      })
    ),
  };
};


// ============================================================
// GET ACTIVE OFFERS
// ============================================================

export const getActiveOffersTool = async () => {

  const offers =
    await getActiveOffers();

  return {
    success: true,

    count: offers.length,

    offers: offers.map(
      (offer) => ({

        id:
          offer._id.toString(),

        name:
          offer.name,

        discountType:
          offer.discountType,

        discountValue:
          offer.discountValue,

        minOrderValue:
          offer.minOrderValue,

        maxDiscount:
          offer.maxDiscount ?? null,

        startAt:
          offer.startAt,

        endAt:
          offer.endAt,

      })
    ),
  };
};


// ============================================================
// ORDER ITEM TYPE
// ============================================================

export interface CalculateOrderToolItem {
  itemName: string;

  variant: string;

  quantity: number;

  addons?: {
    name: string;
    quantity?: number;
  }[];
}


// ============================================================
// CALCULATE CURRENT CART
// ============================================================

export const calculateCurrentCartTool =
  async (
    sessionId: string
  ) => {

    if (!sessionId) {
      throw new Error(
        "Session ID is required"
      );
    }

    const session =
      await getSession(
        sessionId
      );

    if (
      session.items.length ===
      0
    ) {
      throw new Error(
        "Cart is empty"
      );
    }

    const result =
      await calculateOrder(
        session.items.map(
          (item) => ({
            itemName:
              item.itemName,

            variant:
              item.variant,

            quantity:
              item.quantity,

            addons:
              item.addons ?? [],
          })
        )
      );

    await updateSessionCart(
      sessionId,

      session.items,

      result.total
    );

    return {
      success: true,

      sessionId,

      items:
        result.items,

      subtotal:
        result.subtotal,

      offer:
        result.offer,

      discount:
        result.discount,

      total:
        result.total,
    };
  };


// ============================================================
// CREATE CURRENT ORDER
// ============================================================

export const createCurrentOrderTool =
  async (
    sessionId: string
  ) => {

    if (!sessionId) {
      throw new Error(
        "Session ID is required"
      );
    }

    const session =
      await getSession(
        sessionId
      );

    if (
      session.orderId
    ) {
      return {
        success: true,

        alreadyCreated: true,

        orderId:
          session.orderId,

        message:
          "Order was already created for this session",
      };
    }

    if (
      session.items.length ===
      0
    ) {
      throw new Error(
        "Cart is empty"
      );
    }

    const order =
      await createOrder(
        session.items.map(
          (item) => ({
            itemName:
              item.itemName,

            variant:
              item.variant,

            quantity:
              item.quantity,

            addons:
              item.addons ?? [],
          })
        )
      );

    // Keep session active
    // until payment is completed.

    session.orderId =
      order.orderId;

    await session.save();

    return {
      success: true,

      alreadyCreated: false,

      orderId:
        order.orderId,

      subtotal:
        order.subtotal,

      offer:
        order.offer
          ? {
              name:
                order.offer.name,

              discountType:
                order.offer.discountType,

              discountValue:
                order.offer.discountValue,
            }
          : null,

      discount:
        order.discount,

      total:
        order.total,

      paymentStatus:
        order.paymentStatus,

      orderStatus:
        order.orderStatus,
    };
  };


// ============================================================
// CREATE CURRENT PAYMENT
// ============================================================

export const createCurrentPaymentTool =
  async (
    sessionId: string,
    method: "upi" | "cash"
  ) => {

    if (!sessionId) {
      throw new Error(
        "Session ID is required"
      );
    }

    if (
      method !== "upi" &&
      method !== "cash"
    ) {
      throw new Error(
        "Payment method must be upi or cash"
      );
    }

    const session =
      await getSessionById(
        sessionId
      );

    if (!session.orderId) {
      return {
        success: false,
        code: "ORDER_NOT_CREATED",
        error:
          "Order must be created before payment.",
        instruction:
          "First call createCurrentOrder after the customer's explicit order confirmation. Only then call createCurrentPayment.",
      };
    }

    const result =
      await createPayment(
        session.orderId,
        method
      );

    // ========================================================
    // CASH PAYMENT
    //
    // Cash is considered paid immediately at the counter.
    // No manager PIN is required for cash.
    // markPaymentAsPaid() also:
    // - marks payment as paid
    // - marks order as confirmed
    // - generates the receipt
    // - completes the current agent session
    // ========================================================

    if (method === "cash") {

      const paidResult =
        await markPaymentAsPaid(
          result.payment._id.toString()
        );

      const paidPayment =
        "payment" in paidResult
          ? paidResult.payment
          : paidResult;

      const receipt =
        "receipt" in paidResult
          ? paidResult.receipt
          : null;

      const activeSession =
        await getOrCreateActiveSession();

      return {
        success: true,

        orderId:
          session.orderId,

        payment: {
          id:
            paidPayment._id.toString(),

          amount:
            paidPayment.amount,

          method:
            paidPayment.method,

          status:
            paidPayment.status,

          paidAt:
            paidPayment.paidAt
              ? paidPayment.paidAt.toISOString()
              : null,
        },

        status:
          paidPayment.status,

        receipt:
          receipt ?? null,

        receiptReady:
          true,

        alreadyPaid: false,

        newSessionId:
          activeSession.sessionId,

        billReminder:
          "Cash payment confirm ho gaya hai. Sir, bill zaroor  lijiye.",
      };
    }

    // ========================================================
    // UPI / ONLINE PAYMENT
    //
    // Keep existing pending + QR flow.
    // Manager PIN confirmation remains required later.
    // ========================================================

    return {
      success: true,

      orderId:
        session.orderId,

      payment: {
        id:
          result.payment._id.toString(),

        amount:
          result.payment.amount,

        method:
          result.payment.method,

        status:
          result.payment.status,
      },

      status:
        result.payment.status,

      qr:
        result.qr ?? null,

      billReminder:
        "Payment karne ke baad bill zaroor lijiye.",
    };
  };

// ============================================================
// GET CURRENT PAYMENT STATUS
// ============================================================

export const getCurrentPaymentStatusTool =
  async (
    sessionId: string
  ) => {

    if (!sessionId) {
      throw new Error(
        "Session ID is required"
      );
    }

    const session =
      await getSessionById(
        sessionId
      );

    if (!session.orderId) {
      throw new Error(
        "No order exists for this session"
      );
    }

    const payment =
      await getPaymentByOrder(
        session.orderId
      );

    if (!payment) {
      throw new Error(
        "Payment not found"
      );
    }

    return {
      success: true,

      orderId:
        session.orderId,

      paymentId:
        payment._id.toString(),

      amount:
        payment.amount,

      method:
        payment.method,

      status:
        payment.status,

      paidAt:
        payment.paidAt
          ? payment.paidAt.toISOString()
          : null,
    };
  };


// ============================================================
// CONFIRM CURRENT PAYMENT
// MANAGER ONLY
// ============================================================

export const confirmCurrentPaymentTool =
  async (
    sessionId: string,
    managerPin: string,
    transactionId?: string
  ) => {

    if (!sessionId) {
      throw new Error(
        "Session ID is required"
      );
    }

    verifyManagerPin(
      managerPin
    );

    const session =
      await getSessionById(
        sessionId
      );

    if (!session.orderId) {
      throw new Error(
        "No order exists for this session"
      );
    }

    const payment =
      await getPaymentByOrder(
        session.orderId
      );

    if (!payment) {
      throw new Error(
        "Payment not found"
      );
    }

    // --------------------------------------------------------
    // Already paid
    // --------------------------------------------------------

    if (
      payment.status === "paid"
    ) {

      const activeSession =
        await getOrCreateActiveSession();

      return {
        success: true,

        alreadyPaid: true,

        orderId:
          session.orderId,

        paymentId:
          payment._id.toString(),

        amount:
          payment.amount,

        method:
          payment.method,

        status:
          payment.status,

        paidAt:
          payment.paidAt
            ? payment.paidAt.toISOString()
            : null,

        newSessionId:
          activeSession.sessionId,

        receiptReady: true,
      };
    }

    // --------------------------------------------------------
    // Mark paid
    // --------------------------------------------------------

    const paidPaymentResult =
      await markPaymentAsPaid(
        payment._id.toString(),
        transactionId
      );

    const paidPayment =
      "payment" in
      paidPaymentResult
        ? paidPaymentResult.payment
        : paidPaymentResult;

    const newSessionId =
      "newSessionId" in
      paidPaymentResult
        ? paidPaymentResult.newSessionId
        : null;

    const receipt =
      "receipt" in
      paidPaymentResult
        ? paidPaymentResult.receipt
        : null;

    return {
      success: true,

      alreadyPaid: false,

      orderId:
        session.orderId,

      paymentId:
        paidPayment._id.toString(),

      amount:
        paidPayment.amount,

      method:
        paidPayment.method,

      status:
        paidPayment.status,

      paidAt:
        paidPayment.paidAt
          ? paidPayment.paidAt.toISOString()
          : null,

      receipt:
        receipt ?? null,

      receiptReady:
        true,

      newSessionId,
    };
  };


// ============================================================
// ADD TO CART
// ============================================================

export const addToCartTool = async (
  sessionId: string,
  itemName: string,
  variant: string,
  quantity: number,
  addons: {
    name: string;
    quantity?: number;
  }[] = []
) => {

  if (!sessionId) {
    throw new Error(
      "Session ID is required"
    );
  }

  if (!itemName || !variant) {
    throw new Error(
      "Item name and variant are required"
    );
  }

  if (
    !Number.isInteger(
      quantity
    ) ||
    quantity < 1
  ) {
    throw new Error(
      "Quantity must be at least 1"
    );
  }

 const session =
  await getSession(sessionId);

if (session.orderId) {
  throw new Error(
    "Order is already created for this session. Cart can no longer be modified."
  );
}

  const normalizedItemName =
    itemName
      .trim()
      .toLowerCase();

  const normalizedVariant =
    variant
      .trim()
      .toLowerCase();

  const existingItem =
    session.items.find(
      (item) =>
        item.itemName
          .toLowerCase() ===
          normalizedItemName &&
        item.variant
          .toLowerCase() ===
          normalizedVariant
    );

  if (existingItem) {

    existingItem.quantity +=
      quantity;

    if (
      addons.length > 0
    ) {

      existingItem.addons ??=
        [];

      for (
        const addon of addons
      ) {

        const addonName =
          addon.name
            .trim()
            .toLowerCase();

        const addonQuantity =
          addon.quantity ?? 1;

        const existingAddon =
          existingItem.addons.find(
            (itemAddon) =>
              itemAddon.name
                .toLowerCase() ===
              addonName
          );

        if (existingAddon) {

          existingAddon.quantity =
            (existingAddon.quantity ??
              1) +
            addonQuantity;

        } else {

          existingItem.addons.push({
            name:
              addon.name.trim(),

            quantity:
              addonQuantity,
          });
        }
      }
    }

  } else {

    session.items.push({
      itemName:
        itemName.trim(),

      variant:
        variant.trim(),

      quantity,

      addons:
        addons.map(
          (addon) => ({
            name:
              addon.name.trim(),

            quantity:
              addon.quantity ??
              1,
          })
        ),
    });
  }

  await session.save();

  return {
    success: true,

    sessionId:
      session.sessionId,

    items:
      session.items,
  };
};


// ============================================================
// ADD ADDON
// ============================================================

export const addAddonToCartTool =
  async (
    sessionId: string,
    itemName: string,
    variant: string,
    addonName: string,
    addonQuantity: number = 1
  ) => {

    if (!sessionId) {
      throw new Error(
        "Session ID is required"
      );
    }

    if (
      !itemName ||
      !variant ||
      !addonName
    ) {
      throw new Error(
        "Item name, variant and addon name are required"
      );
    }

    if (
      !Number.isInteger(
        addonQuantity
      ) ||
      addonQuantity < 1
    ) {
      throw new Error(
        "Addon quantity must be at least 1"
      );
    }

    const session =
  await getSession(sessionId);

    if (session.orderId) {
  throw new Error(
    "Order is already created for this session. Cart can no longer be modified."
  );
}
    const normalizedItemName =
      itemName
        .trim()
        .toLowerCase();

    const normalizedVariant =
      variant
        .trim()
        .toLowerCase();

    const normalizedAddonName =
      addonName
        .trim()
        .toLowerCase();

    const item =
      session.items.find(
        (cartItem) =>
          cartItem.itemName
            .toLowerCase() ===
            normalizedItemName &&
          cartItem.variant
            .toLowerCase() ===
            normalizedVariant
      );

    if (!item) {
      throw new Error(
        `${itemName} (${variant}) is not in the cart`
      );
    }

    item.addons ??= [];

    const existingAddon =
      item.addons.find(
        (addon) =>
          addon.name
            .toLowerCase() ===
          normalizedAddonName
      );

    if (existingAddon) {

      existingAddon.quantity =
        (existingAddon.quantity ??
          1) +
        addonQuantity;

    } else {

      item.addons.push({
        name:
          addonName.trim(),

        quantity:
          addonQuantity,
      });
    }

    await session.save();

    return {
      success: true,

      sessionId:
        session.sessionId,

      items:
        session.items,
    };
  };


// ============================================================
// REMOVE ADDON
// ============================================================

export const removeAddonFromCartTool =
  async (
    sessionId: string,
    itemName: string,
    variant: string,
    addonName: string
  ) => {

    if (!sessionId) {
      throw new Error(
        "Session ID is required"
      );
    }

    const session =
  await getSession(sessionId);

if (session.orderId) {
  throw new Error(
    "Order is already created for this session. Cart can no longer be modified."
  );
}

    const item =
      session.items.find(
        (cartItem) =>
          cartItem.itemName
            .toLowerCase() ===
            itemName
              .trim()
              .toLowerCase() &&
          cartItem.variant
            .toLowerCase() ===
            variant
              .trim()
              .toLowerCase()
      );

    if (!item) {
      throw new Error(
        `${itemName} (${variant}) is not in the cart`
      );
    }

    if (
      !item.addons ||
      item.addons.length === 0
    ) {
      throw new Error(
        `${itemName} has no add-ons`
      );
    }

    const addonIndex =
      item.addons.findIndex(
        (addon) =>
          addon.name
            .toLowerCase() ===
          addonName
            .trim()
            .toLowerCase()
      );

    if (
      addonIndex === -1
    ) {
      throw new Error(
        `${addonName} is not added to ${itemName}`
      );
    }

    item.addons.splice(
      addonIndex,
      1
    );

    await session.save();

    return {
      success: true,

      sessionId:
        session.sessionId,

      items:
        session.items,
    };
  };


// ============================================================
// UPDATE CART QUANTITY
// ============================================================

export const updateCartQuantityTool =
  async (
    sessionId: string,
    itemName: string,
    variant: string,
    quantity: number
  ) => {

    if (!sessionId) {
      throw new Error(
        "Session ID is required"
      );
    }

    if (
      !Number.isInteger(quantity) ||
      quantity < 0
    ) {
      throw new Error(
        "Quantity must be a non-negative integer"
      );
    }

    const session =
  await getSession(sessionId);

if (session.orderId) {
  throw new Error(
    "Order is already created for this session. Cart can no longer be modified."
  );
}

    const itemIndex =
      session.items.findIndex(
        (cartItem) =>
          cartItem.itemName
            .toLowerCase() ===
            itemName
              .trim()
              .toLowerCase() &&
          cartItem.variant
            .toLowerCase() ===
            variant
              .trim()
              .toLowerCase()
      );

    if (
      itemIndex === -1
    ) {
      throw new Error(
        `${itemName} (${variant}) is not in the cart`
      );
    }

    if (quantity === 0) {

      session.items.splice(
        itemIndex,
        1
      );

    } else {

      session.items[
        itemIndex
      ].quantity = quantity;
    }

    await session.save();

    return {
      success: true,

      sessionId:
        session.sessionId,

      items:
        session.items,
    };
  };