import {
  getAllMenuItems,
} from "../modules/menu/menu.service.js";

import {
  getAllAddOns,
  getAddOnPrice,
} from "../modules/menu/addon.service.js";

import {
  getSession,
  getSessionById,
  updateSessionCart,
  getOrCreateActiveSession,
  cancelSession,
  createSession,
} from "./agentSession.service.js";

import {
  calculateOrder,
  createOrder,
  cancelUnpaidOrder,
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

const normalize = (value: string) => value.trim().toLowerCase();

export const getItemPriceTool = async (
  sessionId: string,
  itemName: string,
  variant: string
) => {

  const session =
    await getSessionById(
      sessionId
    );

  const outletId =
    session.outletId;

  const menu =
    await getAllMenuItems(
      outletId
    );
  const normalizedItem = normalize(itemName);

  const menuItem = menu.find(
    (item) => normalize(item.name) === normalizedItem
  );

  if (!menuItem) {
    throw new Error(
      `Menu item "${itemName}" not found. Use the exact menu name returned by getMenu.`
    );
  }

  if (menuItem.variants.length === 0) {
    throw new Error(
      `"${menuItem.name}" has no size/price configured.`
    );
  }

  const selected = menuItem.variants.find(
    (itemVariant) =>
      normalize(itemVariant.name) === normalize(variant)
  );

  if (!selected) {
    const available = menuItem.variants
      .map((itemVariant) => itemVariant.name)
      .join(", ");

    throw new Error(
      `Size "${variant}" is not available for "${menuItem.name}". Available sizes: ${available}.`
    );
  }

  return {
    success: true,
    itemName: menuItem.name,
    size: selected.name,
    variant: selected.name,
    price: selected.price,
  };
};

// ============================================================
// GET MENU
// ============================================================

export const getMenuTool = async (
  sessionId: string
) => {

  const session =
    await getSessionById(
      sessionId
    );

  const outletId =
    session.outletId;

  const [menu, addons] =
    await Promise.all([
      getAllMenuItems(
        outletId
      ),
      getAllAddOns(
        outletId
      ),
    ]);

  return {
    success: true,

    menu: menu.map((item) => ({
      id: item._id,
      name: item.name,
      category: item.category,
      description: item.description ?? null,
      hasSizeOptions: item.variants.length > 0,
      sizes: item.variants.map((variant) => ({
        name: variant.name,
        price: variant.price,
      })),
      variants: item.variants,
    })),

    availableAddOns: addons.map((addon) => ({
      name: addon.name,
      prices: addon.prices,
    })),
  };
};

// ============================================================
// GET ACTIVE OFFERS
// ============================================================

export const getActiveOffersTool = async (
  sessionId: string
) => {
  if (!sessionId) {
    throw new Error("Session ID is required");
  }

  const session =
    await getSessionById(sessionId);

  const offers =
    await getActiveOffers(
      session.outletId
    );

  return {
    success: true,
    count: offers.length,
    offers: offers.map((offer) => ({
      id: offer._id.toString(),
      name: offer.name,
      discountType: offer.discountType,
      discountValue: offer.discountValue,
      minOrderValue: offer.minOrderValue,
      maxDiscount: offer.maxDiscount ?? null,
      startAt: offer.startAt,
      endAt: offer.endAt,
    })),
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
  session.items.map((item) => ({
    itemName: item.itemName,
    variant: item.variant,
    quantity: item.quantity,
    addons: item.addons ?? [],
  })),
  session.outletId.toString()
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
              item.addons ??
              [],
          })
        ),

        session.outletId.toString()
      );

    if (!order) {
      throw new Error(
        "Order could not be created"
      );
    }

    // Keep session active until
    // payment is completed.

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
                order.offer
                  .discountType,

              discountValue:
                order.offer
                  .discountValue,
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
// CANCEL CURRENT ORDER
// ============================================================

export const cancelCurrentOrderTool =
  async (
    sessionId: string
  ) => {

    if (!sessionId) {
      throw new Error(
        "Session ID is required"
      );
    }

    // Load the session in any state so we can
    // inspect the linked order and preserve its outlet.
    const session =
      await getSessionById(
        sessionId
      );

    if (!session.orderId) {
      throw new Error(
        "No current order exists for this session"
      );
    }

    const outletId =
      session.outletId.toString();

    // The order service is the authority for the
    // unpaid-only cancellation business rule.
    const cancelledOrder =
      await cancelUnpaidOrder(
        session.orderId,
        session.outletId.toString()
      );

    // Cancel the old agent session.
    await cancelSession(
      sessionId
    );

    // Create a fresh session in the SAME outlet.
    const newSession =
      await createSession(
        outletId
      );

    return {
      success: true,
      cancelled: true,
      orderId:
        cancelledOrder.orderId ??
        session.orderId,
      paymentStatus:
        cancelledOrder.paymentStatus ??
        "pending",
      orderStatus:
        cancelledOrder.orderStatus ??
        "cancelled",
      oldSessionId:
        sessionId,
      newSessionId:
        newSession.sessionId,
      message:
        "Current unpaid order has been cancelled. A fresh session has been started.",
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
      throw new Error(
        "Order must be created before payment"
      );
    }

    const result =
      await createPayment(
        session.orderId,
        method,
        session.outletId.toString()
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
          result.payment._id.toString(),
          undefined,
          session.outletId.toString()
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
        await getOrCreateActiveSession(session.outletId.toString());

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
        session.orderId,
        session.outletId.toString()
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
        session.orderId,
        session.outletId.toString()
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
        await getOrCreateActiveSession(session.outletId.toString());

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
        transactionId,
        session.outletId.toString()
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
// MENU / ADD-ON VALIDATION
// ============================================================

const resolveMenuItem = async (
  outletId: string | import("mongoose").Types.ObjectId,
  itemName: string
) => {
  const menu =
    await getAllMenuItems(
      outletId
    );
  const item = menu.find(
    (candidate) => normalize(candidate.name) === normalize(itemName)
  );

  if (!item) {
    throw new Error(
      `Menu item "${itemName}" not found. Use the exact menu name returned by getMenu.`
    );
  }

  return item;
};

const resolveSize = (item: Awaited<ReturnType<typeof resolveMenuItem>>, size: string) => {
  if (item.variants.length === 0) {
    throw new Error(
      `"${item.name}" has no size/price configured. Do not invent a size or price.`
    );
  }

  const selected = item.variants.find(
    (itemVariant) => normalize(itemVariant.name) === normalize(size)
  );

  if (!selected) {
    const available = item.variants.map((itemVariant) => itemVariant.name).join(", ");
    throw new Error(
      `Size "${size}" is not available for "${item.name}". Available sizes: ${available}.`
    );
  }

  return selected;
};

const validateAddOns = async (
  outletId: string | import("mongoose").Types.ObjectId,
  itemName: string,
  size: string,
  addons: { name: string; quantity?: number }[]
) => {
  for (const addon of addons) {
    const quantity = addon.quantity ?? 1;
    if (!addon?.name?.trim() || !Number.isInteger(quantity) || quantity < 1) {
      throw new Error(`Invalid add-on "${addon?.name ?? ""}".`);
    }

    try {
      await getAddOnPrice(
        outletId,
        addon.name.trim(),
        size
      );
    } catch {
      throw new Error(
        `Add-on "${addon.name}" is not available for ${itemName} size "${size}".`
      );
    }
  }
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
      "Item name and size are required"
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
    await getSessionById(
      sessionId
    );

  const outletId =
    session.outletId;

  const menuItem =
    await resolveMenuItem(
      outletId,
      itemName
    );

  const selectedSize =
    resolveSize(
      menuItem,
      variant
    );

  await validateAddOns(
    outletId,
    menuItem.name,
    selectedSize.name,
    addons
  );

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
        menuItem.name,

      variant:
        selectedSize.name,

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
        "Item name, size and add-on name are required"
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
      await getSessionById(
        sessionId
      );

    const outletId =
      session.outletId;

    const menuItem =
      await resolveMenuItem(
        outletId,
        itemName
      );

    const selectedSize =
      resolveSize(
        menuItem,
        variant
      );

    await validateAddOns(
      outletId,
      menuItem.name,
      selectedSize.name,
      [
        {
          name: addonName,
          quantity:
            addonQuantity,
        },
      ]
    );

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
        `${itemName} (size ${variant}) is not in the cart`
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
        `${itemName} (size ${variant}) is not in the cart`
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
        `${itemName} (size ${variant}) is not in the cart`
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