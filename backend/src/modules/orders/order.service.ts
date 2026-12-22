import mongoose from "mongoose";
import { MenuItem } from "../menu/menu.model.js";
import { AddOn } from "../menu/addon.model.js";
import { findApplicableOffer } from "../offers/offer.service.js";
import {
  claimCouponForOrder,
  validateCoupon,
  type CouponTargetItem,
} from "../coupons/coupon.service.js";
import Customer from "../customers/customer.model.js";
import CustomerAddress from "../addresses/address.model.js";
import {
  checkCustomerServiceability,
  getCustomerDeliveryCharge,
  getCustomerTakeawayOutlets,
} from "../serviceability/serviceability.service.js";
import { Order } from "./order.model.js";
import { Payment } from "../payments/payment.model.js";
import { Outlet } from "../outlets/outlet.model.js";
import { buildCustomerOrderDetailsExtras } from "./customerOrderDetails.dto.js";
import { buildCustomerUpiTransactionReference } from "../payments/payment.service.js";
import { PaymentAttempt } from "../payments/payment-attempt.model.js";
import {
  createCustomerPaymentAttempt,
  getBlockingCustomerPaymentAttempt,
  findPaymentAttemptByPaymentId,
} from "../payments/payment-attempt.service.js";
import { assertOrderStatusTransition } from "./orderStatus.service.js";
import { sendCustomerOrderPush } from "../customers/customerOrderPush.service.js";
import { ensureReviewNotificationJob } from "../manual-push/reviewNotification.service.js";
import { observeCustomerOrderFulfillment } from "../analytics/analytics.service.js";
import { observeKitchenOrderLifecycle } from "../analytics/kitchenEfficiency.service.js";
import {
  sendRestaurantOrderAcceptedFcm,
} from "../devices/restaurantOrderNotification.service.js";
import {
  createNewOrderAlertOutboxInSession,
  enqueueNewOrderAlertOutbox,
  createTerminalAlertOutboxInSession,
  enqueueTerminalAlertOutbox,
} from "../order-alerts/orderAlertOutbox.service.js";
import { calculateEtaForOrder, type CustomerEta } from "../eta/eta.service.js";
import { resolveCustomerCodEligibility } from "../customers/customerCodRestriction.service.js";
import { assertOutletCodAvailable } from "../outlets/outletCodRestriction.service.js";
import {
  applyFeaturedCollectionPricing,
} from "../featured-collections/collection-order.service.js";
import {
  assertPromotionCustomerEligibility,
  reservePromotionUsage,
} from "../featured-collections/collection-promotion.usage.js";
import {
  getCollectionContextsForItems,
} from "../featured-collections/featured-collection.service.js";
import {
  claimPhoneNumberOfferForOrder,
  getBestPhoneNumberOfferForCart,
  assertPhoneNumberOfferDeviceRedemptionAllowed,
  releasePhoneNumberOfferReservationForFailedOrder,
} from "../phone-number-offers/phone-number-offer.service.js";

const roundMoney = (value: number) => Math.round(Math.max(0, value) * 100) / 100;


// ============================================================
// CREATE ORDER ITEM INPUT
// ============================================================

export interface CreateOrderItemInput {
  /** Optional stable product identity from the customer cart; validated against the selected outlet. */
  itemId?: string;
  itemName: string;
  variant: string;
  quantity: number;

  addons?: {
    name: string;
    quantity?: number;
  }[];

  promotional?: {
    type: "collection_reward";
    collectionId: string;
    promotionId: string;
  };
}

// ============================================================
// CUSTOMER ORDER INPUT
// ============================================================

export interface CreateCustomerOrderInput {
  items: CreateOrderItemInput[];

  outletId: string;

  addressId?: string;
  fulfillmentType?: "delivery" | "takeaway";
  latitude?: number;
  longitude?: number;

  paymentMethod:
    | "upi"
    | "cash";

  couponCode?: string;
  phoneNumberOfferId?: string;
  /** Resolved from the authenticated CustomerSession; never accepted from the request body. */
  deviceIdentityHash?: string | null;
  paymentAttemptFingerprint?: string;
  idempotencyKey?: string;
}

// ============================================================
// CUSTOMER ORDER CANCELLATION
// ============================================================

const CUSTOMER_ORDER_CANCELLATION_WINDOW_MS =
  60 * 1000;

// The Restaurant App places both confirmed (paid incoming) and preparing
// orders in its active Preparing tab. Queue ranking intentionally spans all
// order sources and is isolated by the backend-owned outletId.
type PreparationQueueOrder = {
  _id: mongoose.Types.ObjectId | string;
  outletId: mongoose.Types.ObjectId | string;
  orderStatus: "confirmed" | "preparing";
  preparingAt?: Date | string | null;
  acceptedAt?: Date | string | null;
  createdAt?: Date | string | null;
};

const getValidTimestamp = (value: Date | string | null | undefined): number | null => {
  if (!value) return null;
  const timestamp = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(timestamp) ? timestamp : null;
};

const getPreparationQueueSortTime = (order: PreparationQueueOrder): number =>
  getValidTimestamp(order.preparingAt) ??
  (order.orderStatus === "preparing" ? getValidTimestamp(order.acceptedAt) : null) ??
  getValidTimestamp(order.createdAt) ??
  0;

const comparePreparationQueueOrders = (
  left: PreparationQueueOrder,
  right: PreparationQueueOrder,
): number => {
  const queueTimeDifference = getPreparationQueueSortTime(left) - getPreparationQueueSortTime(right);
  if (queueTimeDifference !== 0) return queueTimeDifference;

  const leftCreatedAt = getValidTimestamp(left.createdAt) ?? 0;
  const rightCreatedAt = getValidTimestamp(right.createdAt) ?? 0;
  if (leftCreatedAt !== rightCreatedAt) return leftCreatedAt - rightCreatedAt;

  return String(left._id).localeCompare(String(right._id));
};

/**
 * Returns current 1-based positions for active customer order IDs. The queried
 * queue includes every order source so counter/agent work also consumes the
 * same outlet preparation capacity.
 */
const getPreparationQueuePositionMap = async (
  outletIds: Array<mongoose.Types.ObjectId | string | null | undefined>,
): Promise<Map<string, number>> => {
  const uniqueOutletIds = Array.from(
    new Set(outletIds.map((id) => String(id ?? "").trim()).filter(Boolean)),
  );
  const positions = new Map<string, number>();
  if (uniqueOutletIds.length === 0) return positions;

  const queueOrders = await Order.find({
    outletId: { $in: uniqueOutletIds },
    orderStatus: { $in: ["confirmed", "preparing"] },
  })
    .select("_id outletId orderStatus preparingAt acceptedAt createdAt")
    .lean();

  const byOutlet = new Map<string, PreparationQueueOrder[]>();
  for (const order of queueOrders) {
    const outletKey = String(order.outletId);
    const current = byOutlet.get(outletKey) ?? [];
    current.push(order as PreparationQueueOrder);
    byOutlet.set(outletKey, current);
  }

  for (const outletOrders of byOutlet.values()) {
    outletOrders.sort(comparePreparationQueueOrders);
    outletOrders.forEach((order, index) => {
      positions.set(String(order._id), index + 1);
    });
  }

  return positions;
};

const isInActivePreparationQueue = (orderStatus: unknown): boolean =>
  orderStatus === "confirmed" || orderStatus === "preparing";

// ============================================================
// CALCULATE ORDER
// ============================================================

export const calculateOrder = async (
  items: CreateOrderItemInput[],
  outletId: string,
  customerId?: string,
  couponCode?: string,
  applyOffers = true,
  deliveryDistanceKm?: number | null,
) => {
  if (
    !outletId ||
    !outletId.trim()
  ) {
    throw new Error(
      "Outlet is required",
    );
  }

  if (
    !Array.isArray(items) ||
    items.length === 0
  ) {
    throw new Error(
      "At least one item is required",
    );
  }

  const calculatedItems = [];
  const couponTargetItems: CouponTargetItem[] = [];

  let subtotal = 0;

  // ==========================================================
  // ITEMS
  // ==========================================================

  for (
    const inputItem of items
  ) {
    if (
      inputItem.quantity < 1
    ) {
      throw new Error(
        "Quantity must be at least 1",
      );
    }

    // --------------------------------------------------------
    // MENU ITEM - SAME OUTLET ONLY
    // --------------------------------------------------------

    const menuItem = inputItem.itemId
      ? mongoose.isValidObjectId(inputItem.itemId)
        ? await MenuItem.findOne({
            _id: new mongoose.Types.ObjectId(inputItem.itemId),
            outletId,
            active: true,
          })
        : null
      : await MenuItem.findOne({
          outletId,
          name: {
            $regex: `^${inputItem.itemName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
            $options: "i",
          },
          active: true,
        });

    if (!menuItem) {
      throw new Error(
        `Menu item "${inputItem.itemName}" not found`,
      );
    }

    // --------------------------------------------------------
    // VARIANT
    // --------------------------------------------------------

    const variant =
      menuItem.variants.find(
        (v) =>
          v.active !== false &&
          v.name.toLowerCase() ===
          inputItem.variant.toLowerCase(),
      );

    if (!variant) {
      throw new Error(
        `Variant "${inputItem.variant}" not available for "${inputItem.itemName}"`,
      );
    }

    // --------------------------------------------------------
    // ADDONS
    // --------------------------------------------------------

    const addons = [];

    let addonsTotal = 0;

    for (
      const inputAddon of
        inputItem.addons ?? []
    ) {
      const itemAddOnConfigs = Array.isArray(menuItem.addOns)
        ? menuItem.addOns
        : [];
      const hasItemLevelAddOns = itemAddOnConfigs.length > 0;
      const configuredAddOn = itemAddOnConfigs.find(
        (candidate: any) =>
          candidate.active !== false &&
          String(candidate.name).trim().toLowerCase() ===
            inputAddon.name.trim().toLowerCase(),
      );

      if (hasItemLevelAddOns && !configuredAddOn) {
        throw new Error(
          `Add-on "${inputAddon.name}" is not available for "${inputItem.itemName}"`,
        );
      }

      const addon =
        await AddOn.findOne({
          outletId,
          name: {
            $regex:
              `^${inputAddon.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`,
            $options: "i",
          },
          active: true,
        });

      if (!addon) {
        throw new Error(
          `Add-on "${inputAddon.name}" not found`,
        );
      }

      const variantKey = inputItem.variant.trim().toLowerCase() as keyof typeof addon.prices;
      const addonPrice = addon.prices[variantKey];

      if (
        addonPrice ===
        undefined
      ) {
        throw new Error(
          `Add-on "${inputAddon.name}" is not available for variant "${inputItem.variant}"`,
        );
      }

      const addonQuantity =
        inputAddon.quantity ??
        1;

      if (
        !Number.isInteger(
          addonQuantity,
        ) ||
        addonQuantity < 1
      ) {
        throw new Error(
          `Invalid quantity for add-on "${inputAddon.name}"`,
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

    couponTargetItems.push({
      itemId: menuItem._id,
      productKey: menuItem.globalProductKey ?? null,
      category: menuItem.category,
      itemTotal,
    });

    subtotal +=
      itemTotal;
  }

  // ==========================================================
  // OFFER - SAME OUTLET ONLY
  // ==========================================================

  const applicableOffer = applyOffers
    ? await findApplicableOffer(
        outletId,
        subtotal,
        couponTargetItems,
      )
    : null;

  let selectedOffer = applicableOffer;
  let coupon: {
    couponId: mongoose.Types.ObjectId;
    code: string;
    name: string;
    type: "new_user" | "normal";
    discountType: "flat" | "percentage";
    discountValue: number;
  } | null = null;
  let couponDiscount = 0;
  let couponEligibleSubtotal = 0;
  let offerDiscount = applicableOffer?.discount ?? 0;

  if (couponCode?.trim()) {
    if (!customerId) {
      throw new Error("Customer is required to apply a coupon");
    }

    const couponResult = await validateCoupon(
      customerId,
      outletId,
      subtotal,
      couponCode,
      couponTargetItems,
    );

    selectedOffer = null;
    offerDiscount = 0;
    couponDiscount = couponResult.couponDiscount;
    couponEligibleSubtotal = couponResult.eligibleSubtotal;

    coupon = {
      couponId: couponResult.coupon._id,
      code: couponResult.coupon.code,
      name: couponResult.coupon.name,
      type: couponResult.coupon.type,
      discountType: couponResult.coupon.discountType,
      discountValue: couponResult.coupon.discountValue,
    };
  }

  const discount =
    Math.min(
      subtotal,
      offerDiscount + couponDiscount,
    );

  const deliveryCharge =
    deliveryDistanceKm === undefined
      ? 0
      : getCustomerDeliveryCharge(
          deliveryDistanceKm,
          subtotal,
        );

  const total =
    Math.max(
      0,
      subtotal - discount + deliveryCharge,
    );

  // ==========================================================
  // RESULT
  // ==========================================================

  return {
    items:
      calculatedItems,

    // Trusted product IDs/categories/totals computed from this outlet's menu.
    couponTargetItems,
    couponEligibleSubtotal,
    subtotal,

    offer:
      selectedOffer
        ? {
            offerId:
              selectedOffer
                .offer._id,

            name:
              selectedOffer
                .offer.name,

            discountType:
              selectedOffer
                .offer
                .discountType,

            discountValue:
              selectedOffer
                .offer
                .discountValue,
          }
        : null,

    coupon,
    couponDiscount,
    discount,
    deliveryCharge,
    total,
  };
};

// ============================================================
// CREATE COUNTER ORDER
// ============================================================



export const createOrder = async (
  items: CreateOrderItemInput[],
  outletId: string,
) => {
  if (
    !Array.isArray(items) ||
    items.length === 0
  ) {
    throw new Error(
      "At least one item is required",
    );
  }

  if (
    !outletId ||
    !outletId.trim()
  ) {
    throw new Error(
      "Outlet is required",
    );
  }

  const calculated =
    await calculateOrder(
      items,
      outletId,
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

      fulfillmentType:
        "dine_in",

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
// CUSTOMER - CREATE ORDER
// ============================================================

export const createCustomerOrder =
  async (
    customerId: string,
    input: CreateCustomerOrderInput,
  ) => {
    if (
      !customerId ||
      !customerId.trim()
    ) {
      throw new Error(
        "Customer is required",
      );
    }

    if (
      !input ||
      !Array.isArray(
        input.items,
      ) ||
      input.items.length === 0
    ) {
      throw new Error(
        "At least one item is required",
      );
    }

    if (
      !input.outletId ||
      !input.outletId.trim()
    ) {
      throw new Error(
        "Outlet is required",
      );
    }

    const fulfillmentType: "delivery" | "takeaway" =
      input.fulfillmentType === "takeaway"
        ? "takeaway"
        : "delivery";

    if (
      fulfillmentType === "delivery" &&
      (!input.addressId ||
        !input.addressId.trim())
    ) {
      throw new Error(
        "Delivery address is required",
      );
    }

    if (
      input.paymentMethod !==
        "upi" &&
      input.paymentMethod !==
        "cash"
    ) {
      throw new Error(
        "Invalid payment method",
      );
    }

    const idempotencyKey = input.idempotencyKey?.trim() || null;

    // ========================================================
    // IDEMPOTENCY REPLAY
    //
    // Resolve an existing customer payment attempt before any
    // recalculation/reservation work. This prevents a timeout or
    // retry from creating a second order/payment.
    // ========================================================

    if (idempotencyKey) {
      const existingPayment = await Payment.findOne({
        customerId: customerId.trim(),
        idempotencyKey,
      });

      if (existingPayment) {
        const existingOrder = await Order.findOne({
          _id: existingPayment.orderId,
          customerId: customerId.trim(),
          source: "customer_app",
        });

        if (!existingOrder) {
          throw new Error(
            "Existing idempotent payment has no associated customer order",
          );
        }

        const paymentAttempt = existingPayment.paymentAttemptId
          ? await findPaymentAttemptByPaymentId(String(existingPayment._id), customerId.trim())
          : null;

        return {
          order: existingOrder,
          payment: existingPayment,
          paymentAttempt,
          alreadyPaid: existingPayment.status === "paid",
          idempotentReplay: true,
        };
      }
    }

    // ========================================================
    // CUSTOMER
    // ========================================================

    const customer =
      await Customer.findById(
        customerId,
      );

    if (!customer) {
      throw new Error(
        "Customer account not found",
      );
    }

    if (!customer.active) {
      throw new Error(
        "Customer account is inactive",
      );
    }

    if (input.paymentMethod === "upi") {
      const activeAttempt = await getBlockingCustomerPaymentAttempt(customerId.trim());
      if (activeAttempt && String(activeAttempt.idempotencyKey) !== idempotencyKey) {
        throw new Error(
          (activeAttempt as any).recoveryRequired === true
            ? "A previous UPI payment needs review before another UPI payment can be started."
            : "Another UPI payment is already being verified. Please wait for it to finish or cancel it before starting another payment.",
        );
      }
    }

    let resolvedOutletId = input.outletId;
    let deliveryDistanceKm: number | null | undefined = undefined;
    let deliveryAddress:
      | {
          receiverName: string;
          receiverPhone: string;
          addressLine1: string;
          addressLine2?: string;
          landmark?: string;
          city: string;
          state: string;
          pincode: string;
          latitude: number;
          longitude: number;
          deliveryLocationUrl: string;
        }
      | undefined;

    if (fulfillmentType === "delivery") {
      const address =
        await CustomerAddress.findOne(
          {
            _id:
              input.addressId,
            customerId:
              customer._id,
          },
        );

      if (!address) {
        throw new Error(
          "Delivery address not found",
        );
      }

      // ========================================================
      // SERVICEABILITY
      // ========================================================

      const serviceability =
        await checkCustomerServiceability(
          address.latitude,
          address.longitude,
        );

      if (
        !serviceability.available
      ) {
        throw new Error(
          "This delivery address is outside the available outlet delivery range",
        );
      }

      if (
        !serviceability.outlet
      ) {
        throw new Error(
          "No delivery outlet is available for this location",
        );
      }

      // ========================================================
      // OUTLET MUST MATCH SERVICEABILITY
      // ========================================================

      if (
        input.outletId !==
        serviceability.outlet.id
      ) {
        throw new Error(
          "Selected outlet does not serve this delivery address",
        );
      }

      resolvedOutletId =
        serviceability.outlet.id;
      deliveryDistanceKm =
        serviceability.distanceKm;

      deliveryAddress =
        {
          receiverName:
            address.receiverName,

          receiverPhone:
            address.receiverPhone,

          addressLine1:
            address.addressLine1,

          addressLine2:
            address.addressLine2,

          landmark:
            address.landmark,

          city:
            address.city,

          state:
            address.state,

          pincode:
            address.pincode,

          latitude:
            address.latitude,

          longitude:
            address.longitude,

          deliveryLocationUrl:
            `https://www.google.com/maps?q=${address.latitude},${address.longitude}`,
        };
    } else {
      if (
        typeof input.latitude !== "number" ||
        typeof input.longitude !== "number" ||
        !Number.isFinite(input.latitude) ||
        !Number.isFinite(input.longitude)
      ) {
        throw new Error(
          "Current location is required for Take Away",
        );
      }

      const takeawayOutlets =
        await getCustomerTakeawayOutlets(
          input.latitude,
          input.longitude,
        );

      const selected =
        takeawayOutlets.find(
          (item) =>
            item.id ===
            input.outletId,
        );

      if (!selected) {
        throw new Error(
          "Selected pickup outlet is not available",
        );
      }

      if (!selected.available) {
        throw new Error(
          selected.availabilityReason ===
            "NO_SCHEDULE_TODAY"
            ? "Take Away is unavailable today"
            : "Take Away is outside the current pickup time",
        );
      }

      resolvedOutletId =
        selected.id;
    }

    // ========================================================
    // COD PERMISSION
    // ========================================================
    //
    // The legacy customer flag remains the UI-facing state,
    // but the backend identity-level restriction is authoritative.
    // This prevents account deletion + re-registration from
    // bypassing an existing COD restriction.
    // ========================================================

    if (
      input.paymentMethod ===
        "cash"
    ) {
      const codEligibility =
        await resolveCustomerCodEligibility(
          customer.phone,
          customer.cashOnDeliveryEnabled,
        );

      if (
        customer.cashOnDeliveryEnabled !==
        codEligibility.enabled
      ) {
        customer.cashOnDeliveryEnabled =
          codEligibility.enabled;

        await customer.save();
      }

      if (
        !codEligibility.enabled
      ) {
        throw new Error(
          "Cash on Delivery is disabled for this customer",
        );
      }

      // The outlet-level rule is separate from the existing identity-level
      // customer restriction and is evaluated against the outlet resolved
      // above (serviceability for delivery, validated pickup choice for takeaway).
      await assertOutletCodAvailable(resolvedOutletId);
    }

    // ========================================================
    // CALCULATE
    // CUSTOMER COLLECTION PROMOTIONS
    // ========================================================

    const rewardInputs = input.items.filter(
      (item) => item.promotional?.type === "collection_reward",
    );
    const paidItems = input.items.filter(
      (item) => item.promotional?.type !== "collection_reward",
    );

    if (paidItems.length === 0) {
      throw new Error("At least one purchasable item is required");
    }

    const baseCalculation =
      await calculateOrder(
        paidItems,
        resolvedOutletId,
        customerId,
        undefined,
        false,
        deliveryDistanceKm,
      );

    const collectionContexts =
      await getCollectionContextsForItems(
        resolvedOutletId,
        baseCalculation.items.map((item) => String(item.itemId)),
      );

    type CustomerOrderCalculation = Awaited<ReturnType<typeof calculateOrder>> & {
      collectionPromotions?: NonNullable<
        Awaited<ReturnType<typeof applyFeaturedCollectionPricing>>
      >["promotions"];
      phoneNumberOffer?: {
        offerId: mongoose.Types.ObjectId;
        name: string;
        discountPercent: number;
        eligibleSubtotal: number;
        discount: number;
      } | null;
    };

    let collectionCalculation = collectionContexts.length > 0
      ? await applyFeaturedCollectionPricing({
          outletId: resolvedOutletId,
          baseItems: baseCalculation.items,
          contexts: collectionContexts,
          deliveryCharge: baseCalculation.deliveryCharge,
          rewardInputs,
        })
      : null;

    if (rewardInputs.length > 0 && !collectionCalculation) {
      throw new Error("Collection reward item is no longer valid for this cart");
    }

    let effectiveCollectionContexts = collectionCalculation
      ? collectionContexts.filter((context) =>
          collectionCalculation!.promotions.some(
            (promotion) => promotion.collectionId === context.collectionId,
          ),
        )
      : [];

    let allowOutletOfferStacking = effectiveCollectionContexts.some(
      (context) => context.promotion.config.stacking?.allowOutletOffers === true,
    );

    let promotionBaseCalculation = baseCalculation;
    if (allowOutletOfferStacking) {
      promotionBaseCalculation = await calculateOrder(
        paidItems,
        resolvedOutletId,
        customerId,
        undefined,
        true,
        deliveryDistanceKm,
      );
      collectionCalculation = await applyFeaturedCollectionPricing({
        outletId: resolvedOutletId,
        baseItems: promotionBaseCalculation.items,
        contexts: collectionContexts,
        deliveryCharge: promotionBaseCalculation.deliveryCharge,
        rewardInputs,
      });
      effectiveCollectionContexts = collectionCalculation
        ? collectionContexts.filter((context) =>
            collectionCalculation!.promotions.some(
              (promotion) => promotion.collectionId === context.collectionId,
            ),
          )
        : [];

      const finalAllowOutletOfferStacking = effectiveCollectionContexts.some(
        (context) => context.promotion.config.stacking?.allowOutletOffers === true,
      );
      if (!finalAllowOutletOfferStacking) {
        promotionBaseCalculation = baseCalculation;
        collectionCalculation = collectionContexts.length > 0
          ? await applyFeaturedCollectionPricing({
              outletId: resolvedOutletId,
              baseItems: baseCalculation.items,
              contexts: collectionContexts,
              deliveryCharge: baseCalculation.deliveryCharge,
              rewardInputs,
            })
          : null;
        effectiveCollectionContexts = collectionCalculation
          ? collectionContexts.filter((context) =>
              collectionCalculation!.promotions.some(
                (promotion) => promotion.collectionId === context.collectionId,
              ),
            )
          : [];
      }
    }

    const couponLocked = effectiveCollectionContexts.length > 0;

    // Phone Number Offers are independently evaluated from the authenticated
    // customer's database phone. They never stack with ordinary Customer
    // Coupons and are conservatively suppressed whenever an actual Featured
    // Collection promotion is active, preserving existing collection rules.
    if (couponLocked && input.phoneNumberOfferId) {
      throw new Error("Phone Number Offer is not compatible with the active Featured Collection promotion; refresh your cart");
    }
    const phoneNumberOfferCalculation = !couponLocked
      ? await getBestPhoneNumberOfferForCart({
          customerId: customer._id,
          outletId: resolvedOutletId,
          fulfillmentType,
          subtotal: baseCalculation.subtotal,
          items: baseCalculation.couponTargetItems,
          deviceIdentityHash: input.deviceIdentityHash ?? null,
        })
      : null;
    if (phoneNumberOfferCalculation && !input.phoneNumberOfferId) {
      throw new Error("A Phone Number Offer is available. Refresh your cart to apply the automatic offer before checkout");
    }
    if (input.phoneNumberOfferId &&
      (!phoneNumberOfferCalculation || phoneNumberOfferCalculation.offer._id.toString() !== input.phoneNumberOfferId)) {
      await assertPhoneNumberOfferDeviceRedemptionAllowed(
        input.phoneNumberOfferId,
        input.deviceIdentityHash,
      );
      throw new Error("Phone Number Offer eligibility changed during checkout; please refresh your cart");
    }

    for (const context of effectiveCollectionContexts) {
      await assertPromotionCustomerEligibility(context.promotion, customerId);
    }

    if (couponLocked && input.couponCode?.trim()) {
      throw new Error(
        "Customer coupons cannot be used when this Featured Collection promotion is active",
      );
    }

    const couponCalculation =
      !couponLocked && !phoneNumberOfferCalculation && input.couponCode?.trim()
        ? await calculateOrder(
            paidItems,
            resolvedOutletId,
            customerId,
            input.couponCode,
            false,
            deliveryDistanceKm,
          )
        : null;

    let calculated: CustomerOrderCalculation;

    if (collectionCalculation && effectiveCollectionContexts.length > 0) {
      const stackedCouponDiscount = couponCalculation?.couponDiscount ?? 0;
      const stackedOfferDiscount = promotionBaseCalculation.offer ? promotionBaseCalculation.discount : 0;
      calculated = {
        ...collectionCalculation,
        offer: promotionBaseCalculation.offer ?? null,
        coupon: couponCalculation?.coupon ?? null,
        couponDiscount: stackedCouponDiscount,
        discount: roundMoney(collectionCalculation.discount + stackedOfferDiscount + stackedCouponDiscount),
        total: roundMoney(Math.max(0, collectionCalculation.total - stackedOfferDiscount - stackedCouponDiscount)),
        // Preserve the trusted product targeting resolved by calculateOrder.
        // Featured Collection pricing returns its own item/price shape and does
        // not include coupon metadata. Coupons are locked while a collection
        // promotion is active, so the eligible subtotal remains zero here.
        couponTargetItems:
          couponCalculation?.couponTargetItems ??
          promotionBaseCalculation.couponTargetItems,
        couponEligibleSubtotal:
          couponCalculation?.couponEligibleSubtotal ?? 0,
        collectionPromotions: collectionCalculation.promotions,
      };
    } else {
      calculated = await calculateOrder(
        input.items,
        resolvedOutletId,
        customerId,
        phoneNumberOfferCalculation ? undefined : input.couponCode,
        false,
        deliveryDistanceKm,
      );
    }

    if (phoneNumberOfferCalculation) {
      // The phone-number offer wins over an ordinary coupon. No CustomerCoupon
      // redemption or campaign usage is claimed for this order.
      calculated.coupon = null;
      calculated.couponDiscount = 0;
      calculated.discount = roundMoney(calculated.discount + phoneNumberOfferCalculation.discountAmount);
      calculated.total = roundMoney(Math.max(0, calculated.total - phoneNumberOfferCalculation.discountAmount));
      calculated.phoneNumberOffer = {
        offerId: phoneNumberOfferCalculation.offer._id,
        name: phoneNumberOfferCalculation.offer.name,
        discountPercent: phoneNumberOfferCalculation.discountPercent,
        eligibleSubtotal: phoneNumberOfferCalculation.eligibleSubtotal,
        discount: phoneNumberOfferCalculation.discountAmount,
      };
    }

    const createdAt =
      new Date();

    const cancellationDeadline =
      new Date(
        createdAt.getTime() +
          CUSTOMER_ORDER_CANCELLATION_WINDOW_MS,
      );

    // ========================================================
    // ORDER ID
    // ========================================================

    const orderId =
      `PWY-${Date.now()}-${Math.floor(
        Math.random() * 1000,
      )
        .toString()
        .padStart(3, "0")}`;

    // ========================================================
    // ATOMIC ORDER + PAYMENT CREATION
    // ========================================================

    const session =
      await mongoose.startSession();

    try {
      let createdOrder: InstanceType<typeof Order> | null = null;
      let createdPayment: InstanceType<typeof Payment> | null = null;
      let createdPaymentAttempt: InstanceType<typeof PaymentAttempt> | null = null;

      await session.withTransaction(async () => {
        // Recheck immediately before creating a new COD order. The earlier
        // checkout-time check is only an optimization; this server-side check
        // remains authoritative if an Admin schedule changed during pricing.
        if (input.paymentMethod === "cash") {
          await assertOutletCodAvailable(resolvedOutletId);
        }

        createdOrder = new Order(
            {
              orderId,
              outletId: new mongoose.Types.ObjectId(resolvedOutletId),
              customerId: customer._id,
              customerPhone: customer.phone,
              source: "customer_app",
              fulfillmentType,
              ...(deliveryAddress
                ? { deliveryAddress }
                : {}),
              customerCancellationDeadlineAt: cancellationDeadline,
              cancelledAt: null,
              cancellationReason: null,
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
              coupon: calculated.coupon
                ? {
                    couponId: calculated.coupon.couponId,
                    code: calculated.coupon.code,
                    name: calculated.coupon.name,
                    type: calculated.coupon.type,
                    discountType: calculated.coupon.discountType,
                    discountValue: calculated.coupon.discountValue,
                    discount: calculated.couponDiscount,
                  }
                : null,
              phoneNumberOffer: calculated.phoneNumberOffer ?? null,
              collectionPromotions: "promotions" in calculated
                ? calculated.promotions
                : undefined,
              discount: calculated.discount,
              deliveryCharge: calculated.deliveryCharge,
              total: calculated.total,
              paymentMethod: input.paymentMethod,
              paymentStatus: "pending",
              orderStatus: "pending",
              acceptedBy: null,
              acceptedAt: null,
              createdAt,
              updatedAt: createdAt,
            },

        );
        await createdOrder.save({ session });

        if (!createdOrder) {
          throw new Error("Failed to create customer order");
        }

        for (const context of effectiveCollectionContexts) {
          const reservations = await reservePromotionUsage(
            context.promotion,
            customerId,
            session,
          );
          const storedPromotion = createdOrder.collectionPromotions?.find(
            (promotion) => promotion.promotionId === context.promotion.id,
          );

          if (storedPromotion && reservations.length > 0) {
            storedPromotion.usageReservations = reservations;
          }
        }

        createdOrder.markModified("collectionPromotions");
        await createdOrder.save({ session });

        if (input.couponCode?.trim() && calculated.coupon) {
          await claimCouponForOrder(
            session,
            {
              customerId: customer._id,
              outletId: new mongoose.Types.ObjectId(resolvedOutletId),
              subtotal: calculated.subtotal,
              couponCode: input.couponCode,
              expectedCouponId: calculated.coupon.couponId,
              items: calculated.couponTargetItems,
              discount: calculated.couponDiscount,
              orderId: createdOrder._id,
              orderReference: createdOrder.orderId,
            },
          );
        }

        if (calculated.phoneNumberOffer) {
          await claimPhoneNumberOfferForOrder(session, {
            customerId: customer._id,
            outletId: resolvedOutletId,
            fulfillmentType,
            subtotal: calculated.subtotal,
            items: calculated.couponTargetItems,
            offerId: calculated.phoneNumberOffer.offerId.toString(),
            expectedDiscount: calculated.phoneNumberOffer.discount,
            expectedDiscountPercent: calculated.phoneNumberOffer.discountPercent,
            expectedEligibleSubtotal: calculated.phoneNumberOffer.eligibleSubtotal,
            deviceIdentityHash: input.deviceIdentityHash ?? null,
            orderId: createdOrder._id,
            orderReference: createdOrder.orderId,
          });
        }

        const payments = await Payment.create(
          [
            {
              orderId: createdOrder._id,
              orderReference: createdOrder.orderId,
              outletId: new mongoose.Types.ObjectId(resolvedOutletId),
              amount: createdOrder.total,
              method: input.paymentMethod,
              status: "pending",
              customerId: customer._id,
              ...(idempotencyKey ? { idempotencyKey } : {}),
              ...(input.paymentMethod === "upi"
                ? {
                    upiTransactionReference: buildCustomerUpiTransactionReference(
                      createdOrder.orderId,
                    ),
                    upiStatus: "created",
                  }
                : {}),
            },
          ],
          { session },
        );

        createdPayment = payments[0] ?? null;

        if (!createdPayment) {
          throw new Error("Failed to create customer payment");
        }

        if (input.paymentMethod === "upi") {
          createdPaymentAttempt = await createCustomerPaymentAttempt(
            session,
            {
              customerId: customer._id,
              orderId: createdOrder._id,
              paymentId: createdPayment._id,
              idempotencyKey: idempotencyKey ?? `PWY-${createdOrder.orderId}`,
              checkoutFingerprint: String(input.paymentAttemptFingerprint ?? "").trim() || `legacy-${createdOrder.orderId}`,
            },
          );
          createdPayment.paymentAttemptId = createdPaymentAttempt._id;
          await createdPayment.save({ session });
        }

        // Customer COD is eligible immediately after the atomic Order + Payment
        // transaction commits. Persist the INITIAL and +60s reminder events in
        // the same transaction; UPI is added only after genuine payment success.
        if (input.paymentMethod === "cash" && createdOrder) {
          await createNewOrderAlertOutboxInSession(createdOrder, session);
        }
      });

      if (!createdOrder || !createdPayment) {
        throw new Error(
          "Customer order transaction completed without order/payment",
        );
      }

      // Customer UPI orders are not announced as placed until the UPI
      // intent reports success. COD keeps its existing immediate push.
      if (input.paymentMethod === "cash") {
        const createdOrderCustomerId =
          (createdOrder as InstanceType<typeof Order>).customerId;

        if (createdOrderCustomerId) {
          await sendCustomerOrderPush(
            createdOrderCustomerId,
            (createdOrder as InstanceType<typeof Order>).orderId,
            "order_placed",
          );
        }
      }

      // FCM dispatch happens only after the order/payment/outbox transaction
      // commits. If Cloud Tasks is temporarily unavailable, the durable outbox
      // remains for the Cloud Scheduler sweeper to recover.
      if (input.paymentMethod === "cash") {
        void enqueueNewOrderAlertOutbox(String((createdOrder as InstanceType<typeof Order>)._id))
          .catch((error) => console.error("[ORDER_ALERT_OUTBOX] COD enqueue failed", error instanceof Error ? error.message : "unknown"));
      }

      return {
        order: createdOrder,
        payment: createdPayment,
        paymentAttempt: createdPaymentAttempt,
        alreadyPaid: false,
        idempotentReplay: false,
      };
    } catch (error: any) {
      // A concurrent retry can race through the initial idempotency lookup.
      // The unique database index is the final guard; turn that race into the
      // same idempotent response instead of creating a duplicate.
      if (
        input.paymentMethod === "upi" &&
        idempotencyKey &&
        error?.code === 11000
      ) {
        const existingPayment = await Payment.findOne({
          customerId: customer._id,
          idempotencyKey,
        });

        if (existingPayment) {
          const existingOrder = await Order.findOne({
            _id: existingPayment.orderId,
            customerId: customer._id,
            source: "customer_app",
          });

          if (existingOrder) {
            const paymentAttempt = existingPayment.paymentAttemptId
              ? await findPaymentAttemptByPaymentId(String(existingPayment._id), String(customer._id))
              : null;

            return {
              order: existingOrder,
              payment: existingPayment,
              paymentAttempt,
              alreadyPaid: existingPayment.status === "paid",
              idempotentReplay: true,
            };
          }
        }
      }

      if (
        input.paymentMethod === "upi" &&
        error?.code === 11000 &&
        String(error?.message || "").toLowerCase().includes("customer_one_blocking_payment_attempt")
      ) {
        throw new Error(
          "Another UPI payment is already being verified. Please wait for it to finish or cancel it before starting another payment.",
        );
      }

      console.error(
        "[CUSTOMER ORDER] ATOMIC CREATE FAILED:",
        error,
      );
      throw error;
    } finally {
      await session.endSession();
    }
  };

// ============================================================
// GET ORDERS FOR ONE OUTLET
//
// Restaurant/Admin visibility:
//
// 1. All paid orders.
// 2. Cancelled orders.
// 3. Customer COD orders that are still pending/unpaid.
//
// Customer COD orders are intentionally visible because the
// restaurant must manually accept them before preparation.
//
// Existing counter/admin behavior remains outlet-scoped.
// ============================================================

export const getAllOrders =
  async (
    outletId: string,
  ) => {
    if (!outletId || !outletId.trim()) {
      throw new Error("Outlet is required");
    }

    return await Order.find({
      outletId: outletId.trim(),
      $or: [
        {
          orderStatus: {
            $in: [
              "confirmed",
              "preparing",
              "ready",
              "delivery",
              "completed",
              "cancelled",
            ],
          },
        },
        {
          source: "customer_app",
          paymentMethod: "cash",
          paymentStatus: "pending",
          orderStatus: "pending",
        },
      ],
    }).sort({
      createdAt: -1,
    });
  };

// ============================================================
// CUSTOMER - GET ORDERS
// ============================================================

export const getCustomerOrders =
  async (
    customerId: string,
  ) => {
    if (
      !customerId ||
      !customerId.trim()
    ) {
      throw new Error(
        "Customer is required",
      );
    }

    const orders = await Order.find({
      customerId,

      source:
        "customer_app",
    })
      .sort({
        createdAt: -1,
      })
      .lean();

    // Keep the existing authenticated bulk orders API as the one polling
    // source for the customer app. The preparation rank is calculated from
    // every active order in the same outlet, not just this customer's orders.
    const queueOutletIds = orders
      .filter((order) => isInActivePreparationQueue(order.orderStatus))
      .map((order) => order.outletId);
    const preparationQueuePositions = await getPreparationQueuePositionMap(queueOutletIds);

    // Enrich active, payment-eligible orders with the same server ETA
    // calculation used by the order-detail endpoint.
    const trackableStatuses = new Set([
      "pending",
      "confirmed",
      "preparing",
      "ready",
      "delivery",
    ]);

    return await Promise.all(
      orders.map(async (order) => {
        const isActive = trackableStatuses.has(String(order.orderStatus));
        const isPaidOnlineOrder =
          String(order.paymentMethod ?? "").toLowerCase() !== "upi" ||
          String(order.paymentStatus ?? "").toLowerCase() === "paid";

        const preparationQueuePosition = isInActivePreparationQueue(order.orderStatus)
          ? preparationQueuePositions.get(String(order._id)) ?? null
          : null;

        if (!isActive || !isPaidOnlineOrder) {
          return {
            ...order,
            preparationQueuePosition,
            customerEta: null,
          };
        }

        try {
          const customerEta = await calculateEtaForOrder(order);
          return {
            ...order,
            preparationQueuePosition,
            customerEta,
          };
        } catch (error) {
          console.warn("[ETA] Bulk customer order ETA calculation failed", {
            orderId: order.orderId,
            error: error instanceof Error ? error.message : error,
          });

          return {
            ...order,
            preparationQueuePosition,
            customerEta: null,
          };
        }
      }),
    );
  };

// ============================================================
// CUSTOMER - GET SINGLE ORDER
// ============================================================

export const getCustomerOrderById =
  async (
    customerId: string,
    orderId: string,
  ) => {
    if (
      !customerId ||
      !customerId.trim()
    ) {
      throw new Error(
        "Customer is required",
      );
    }

    if (
      !orderId ||
      !orderId.trim()
    ) {
      throw new Error(
        "Order ID is required",
      );
    }

    const order =
      await Order.findOne({
        orderId:
          orderId.trim(),

        customerId,

        source:
          "customer_app",
      }).lean();

    if (!order) {
      throw new Error(
        "Order not found",
      );
    }

    // Resolve all presentation data from the authenticated order's own
    // references. The client never supplies an outlet ID for this lookup.
    const productIds = Array.from(
      new Set(
        (order.items ?? [])
          .map((item) => String(item.itemId ?? ""))
          .filter((id) => mongoose.isValidObjectId(id)),
      ),
    );

    const [outlet, payment, menuImages] = await Promise.all([
      Outlet.findById(order.outletId)
        .select("name location supportPhone whatsappNumber")
        .lean(),
      Payment.findOne({ orderId: order._id })
        .sort({ createdAt: -1 })
        .select("method status amount transactionId upiTransactionReference cashfreeBankReference cashfreePaymentId upiProviderTransactionId paidAt createdAt")
        .lean(),
      productIds.length > 0
        ? MenuItem.find({
            _id: { $in: productIds },
            outletId: order.outletId,
          })
            .select("_id imageUrl")
            .lean()
        : Promise.resolve([]),
    ]);

    let customerEta: CustomerEta | null = null;

    try {
      customerEta =
        await calculateEtaForOrder(
          order,
        );
    } catch (error) {
      console.warn(
        "[ETA] Customer order read ETA calculation failed",
        error instanceof Error
          ? error.message
          : error,
      );
    }

    const detailsExtras = buildCustomerOrderDetailsExtras({
      order,
      outlet,
      payment,
      menuImages,
    });
    const preparationQueuePositions = isInActivePreparationQueue(order.orderStatus)
      ? await getPreparationQueuePositionMap([order.outletId])
      : new Map<string, number>();

    return {
      ...order,
      ...detailsExtras,
      preparationQueuePosition: preparationQueuePositions.get(String(order._id)) ?? null,
      ...(customerEta
        ? { customerEta }
        : {}),
    };
  };

// ============================================================
// CUSTOMER - CANCEL ORDER
//
// First 60 seconds only.
// Paid + unpaid both allowed.
// ============================================================

export const cancelCustomerOrder = async (
  customerId: string,
  orderId: string,
  cancellationReason?: string,
) => {
  if (!customerId || !customerId.trim()) {
    throw new Error("Customer is required");
  }

  if (!orderId || !orderId.trim()) {
    throw new Error("Order ID is required");
  }

  const cleanCustomerId = customerId.trim();
  const cleanOrderId = orderId.trim();

  const reason =
    typeof cancellationReason === "string"
      ? cancellationReason.trim()
      : "";

  if (reason.length > 200) {
    throw new Error(
      "Cancellation reason must be 200 characters or less",
    );
  }

  const finalReason =
    reason || "Customer cancelled the order";

  const now = new Date();

  const session = await mongoose.startSession();

  try {
    let cancelledOrder:
      | InstanceType<typeof Order>
      | null = null;

    let cleanedPayment:
      | InstanceType<typeof Payment>
      | null = null;

    await session.withTransaction(async () => {
      // ========================================================
      // FIND CUSTOMER ORDER
      // ========================================================

      const order = await Order.findOne({
        orderId: cleanOrderId,
        customerId: cleanCustomerId,
        source: "customer_app",
      }).session(session);

      if (!order) {
        throw new Error("Order not found");
      }

      // ========================================================
      // ALREADY CANCELLED
      // ========================================================

      if (order.orderStatus === "cancelled") {
        throw new Error("Order is already cancelled");
      }

      if (order.orderStatus !== "pending") {
        throw new Error(
          "Only pending orders can be cancelled by the customer",
        );
      }

      // ========================================================
      // ONLY CUSTOMER-CANCELLABLE PAYMENT STATES
      // ========================================================

      if (order.paymentStatus === "paid") {
        throw new Error(
          "Paid orders cannot be cancelled",
        );
      }

      // ========================================================
      // 60-SECOND CUSTOMER CANCELLATION WINDOW
      // ========================================================

      const deadline =
        order.customerCancellationDeadlineAt;

      if (
        !deadline ||
        deadline.getTime() < now.getTime()
      ) {
        throw new Error(
          "Order cancellation window has expired",
        );
      }

      // ========================================================
      // FIND PAYMENT
      //
      // Payment is retained for audit/history.
      // It is NEVER deleted during cancellation.
      // ========================================================

      const payment = await Payment.findOne({
        orderReference: order.orderId,
        outletId: order.outletId,
        orderId: order._id,
      }).session(session);

      // A payment that is already paid means cancellation
      // must not proceed, even if Order.paymentStatus is stale.
      if (
        payment &&
        payment.status === "paid"
      ) {
        throw new Error(
          "Paid payments cannot be cancelled",
        );
      }

      // ========================================================
      // CANCEL ORDER
      // ========================================================

      order.orderStatus = "cancelled";

      order.paymentStatus = "failed";

      order.cancelledAt = now;

      order.cancellationReason =
        finalReason;

      await order.save({
        session,
      });
      await createTerminalAlertOutboxInSession(order, "CANCELLED", session);

      await releasePhoneNumberOfferReservationForFailedOrder(session, order);

      cancelledOrder = order;

      // ========================================================
      // PAYMENT CLEANUP
      //
      // Keep the payment document.
      // Change only pending -> failed.
      // ========================================================

      if (
        payment &&
        payment.status === "pending"
      ) {
        payment.status = "failed";

        await payment.save({
          session,
        });

        cleanedPayment = payment;
      }
    });

    // ==========================================================
    // SUCCESS
    // ==========================================================

    if (!cancelledOrder) {
      throw new Error(
        "Order cancellation transaction failed",
      );
    }

    const cancelledOrderToNotify =
      cancelledOrder as InstanceType<typeof Order>;

    if (cancelledOrderToNotify.source === "customer_app") {
      void enqueueTerminalAlertOutbox(String(cancelledOrderToNotify._id))
        .catch((error) => console.error("[ORDER_ALERT_OUTBOX] customer cancellation enqueue failed", error instanceof Error ? error.message : "unknown"));
    }

    if (
      cancelledOrderToNotify.source === "customer_app" &&
      cancelledOrderToNotify.customerId
    ) {
      await sendCustomerOrderPush(
        cancelledOrderToNotify.customerId,
        cancelledOrderToNotify.orderId,
        "cancelled",
      );
    }

    return {
      cancelled: true,
      order: cancelledOrder,
      payment: cleanedPayment,
    };
  } catch (error) {
    console.error(
      "[CUSTOMER ORDER] CANCELLATION FAILED:",
      error,
    );

    throw error;
  } finally {
    await session.endSession();
  }
};

// ============================================================
// ACCEPT / CLAIM ORDER
//
// Existing paid flow:
//   paid + confirmed -> preparing
//
// New customer COD flow:
//   customer_app + cash + pending + pending
//        -> preparing
//
// COD remains unpaid until payment is actually collected.
// ============================================================

// ============================================================
// ACCEPT / CLAIM ORDER
//
// Allowed:
//
// A) Existing paid order
//    paymentStatus = paid
//    orderStatus = confirmed
//
// B) Customer COD order
//    source = customer_app
//    paymentMethod = cash
//    paymentStatus = pending
//    orderStatus = pending
//
// Both are atomically claimed.
//
// Exactly one manager/owner can accept.
// ============================================================

export const acceptOrder =
  async (
    orderId: string,
    outletId: string,
    acceptedBy: string,
  ) => {
    if (!orderId?.trim()) throw new Error("Order ID is required");
    if (!outletId?.trim()) throw new Error("Outlet is required");
    if (!acceptedBy?.trim()) throw new Error("Accepting user is required");

    const session = await mongoose.startSession();
    let currentOrder: InstanceType<typeof Order> | null = null;
    const acceptedFromOrderRef: { value: InstanceType<typeof Order> | null } = { value: null };
    let order: InstanceType<typeof Order> | null = null;
    try {
      await session.withTransaction(async () => {
        currentOrder = await Order.findOne({ orderId: orderId.trim(), outletId: outletId.trim() }).session(session);
        if (!currentOrder) throw new Error(`Order "${orderId}" not found in this outlet`);
        acceptedFromOrderRef.value = currentOrder;

        const isCustomerCod = currentOrder.source === "customer_app"
          && currentOrder.paymentMethod === "cash"
          && currentOrder.paymentStatus === "pending"
          && currentOrder.orderStatus === "pending";

        if (isCustomerCod) {
          const pendingPayment = await Payment.findOne({
            orderId: currentOrder._id,
            orderReference: currentOrder.orderId,
            outletId: currentOrder.outletId,
            method: "cash",
            status: "pending",
          }).session(session);
          if (!pendingPayment) throw new Error("Customer COD order cannot be accepted because its pending payment record is missing");
          if (pendingPayment.amount !== currentOrder.total) throw new Error("Customer COD payment amount does not match order total");
        }

        const acceptedAt = new Date();
        order = await Order.findOneAndUpdate({
          orderId: orderId.trim(),
          outletId: outletId.trim(),
          $and: [
            { $or: [
              { paymentStatus: "paid", orderStatus: "confirmed" },
              { source: "customer_app", paymentMethod: "cash", paymentStatus: "pending", orderStatus: "pending" },
            ] },
            { $or: [{ acceptedBy: { $exists: false } }, { acceptedBy: null }, { acceptedBy: "" }] },
          ],
        }, {
          $set: {
            acceptedBy: acceptedBy.trim(),
            acceptedAt,
            preparingAt: currentOrder.preparingAt ?? (currentOrder.orderStatus === "confirmed" ? currentOrder.createdAt ?? acceptedAt : acceptedAt),
            orderStatus: "preparing",
          },
        }, { returnDocument: "after", runValidators: true, session });

        if (order?.source === "customer_app") {
          await createTerminalAlertOutboxInSession(order, "ACCEPTED", session);
        }
      });
    } finally {
      await session.endSession();
    }

    if (order) {
      const acceptedOrder = order as InstanceType<typeof Order>;
      const previousOrderSnapshot = acceptedFromOrderRef.value;
      if (!previousOrderSnapshot) {
        throw new Error("Accepted order is missing its pre-acceptance snapshot");
      }
      void observeKitchenOrderLifecycle(acceptedOrder, "preparing", acceptedOrder.acceptedAt, {
        action: "preparing_started",
        previousStatus: previousOrderSnapshot.orderStatus,
        newStatus: "preparing",
      });

      if (acceptedOrder.source === "customer_app") {
        void enqueueTerminalAlertOutbox(String(acceptedOrder._id))
          .catch((error) => console.error("[ORDER_ALERT_OUTBOX] accepted enqueue failed", error instanceof Error ? error.message : "unknown"));
      } else {
        // Keep the existing direct restaurant notification behavior for
        // counter/POS orders that do not use the Customer App outbox flow.
        await sendRestaurantOrderAcceptedFcm({ orderId: acceptedOrder.orderId, outletId: String(acceptedOrder.outletId) });
      }

      if (acceptedOrder.source === "customer_app" && acceptedOrder.customerId) {
        await sendCustomerOrderPush(acceptedOrder.customerId, acceptedOrder.orderId, "order_accepted");
        await sendCustomerOrderPush(acceptedOrder.customerId, acceptedOrder.orderId, "preparing");
      }

      return { accepted: true, order: acceptedOrder };
    }

    const existing = await Order.findOne({ orderId: orderId.trim(), outletId: outletId.trim() })
      .select("orderId outletId customerId source paymentMethod paymentStatus orderStatus acceptedBy acceptedAt");
    if (!existing) throw new Error(`Order "${orderId}" not found in this outlet`);
    if (existing.acceptedBy) return { accepted: false, order: existing, reason: "already_accepted" };
    const isCustomerCod = existing.source === "customer_app" && existing.paymentMethod === "cash" && existing.paymentStatus === "pending" && existing.orderStatus === "pending";
    if (isCustomerCod) throw new Error("Customer COD order could not be accepted");
    if (existing.paymentStatus !== "paid") throw new Error("Only paid orders or customer COD orders can be accepted");
    if (existing.orderStatus !== "confirmed") return { accepted: false, order: existing, reason: "already_accepted" };
    throw new Error("Order could not be accepted");
  };

// ============================================================
// ADMIN / OWNER - CANCEL ORDER
// ============================================================

export const cancelAdminOrder = async (
  orderId: string,
  outletId: string,
  cancellationReason?: string,
) => {
  if (!orderId?.trim()) throw new Error("Order ID is required");
  if (!outletId?.trim()) throw new Error("Outlet is required");

  const reason =
    typeof cancellationReason === "string"
      ? cancellationReason.trim()
      : "";

  if (reason.length > 200) {
    throw new Error(
      "Cancellation reason must be 200 characters or less",
    );
  }

  const session = await mongoose.startSession();

  try {
    let cancelledOrder: InstanceType<typeof Order> | null = null;
    let updatedPayment: InstanceType<typeof Payment> | null = null;

    await session.withTransaction(async () => {
      const order = await Order.findOne({
        orderId: orderId.trim(),
        outletId: outletId.trim(),
      }).session(session);

      if (!order) {
        throw new Error(
          `Order "${orderId}" not found in this outlet`,
        );
      }

      if (order.orderStatus === "completed") {
        throw new Error("Completed orders cannot be cancelled");
      }

      if (order.orderStatus === "cancelled") {
        throw new Error("Order is already cancelled");
      }

      const now = new Date();

      order.orderStatus = "cancelled";
      order.cancelledAt = now;
      order.cancellationReason =
        reason || "Cancelled by owner";

      if (order.paymentStatus === "pending") {
        order.paymentStatus = "failed";
      }

      await order.save({ session });
      await createTerminalAlertOutboxInSession(order, "CANCELLED", session);
      if (order.paymentStatus !== "paid") {
        // An unpaid/failed customer offer reservation must not permanently
        // consume the device's one redemption after an Admin/Manager cancel.
        await releasePhoneNumberOfferReservationForFailedOrder(session, order);
      }
      cancelledOrder = order;

      const payment = await Payment.findOne({
        orderReference: order.orderId,
        outletId: order.outletId,
        orderId: order._id,
      }).session(session);

      if (payment && payment.status === "pending") {
        payment.status = "failed";
        await payment.save({ session });
        updatedPayment = payment;
      }
    });

    if (!cancelledOrder) {
      throw new Error(
        "Order cancellation transaction failed",
      );
    }

    const cancelledOrderToNotify =
      cancelledOrder as InstanceType<typeof Order>;

    if (cancelledOrderToNotify.source === "customer_app") {
      void enqueueTerminalAlertOutbox(String(cancelledOrderToNotify._id))
        .catch((error) => console.error("[ORDER_ALERT_OUTBOX] admin cancellation enqueue failed", error instanceof Error ? error.message : "unknown"));
    }

    if (
      cancelledOrderToNotify.source === "customer_app" &&
      cancelledOrderToNotify.customerId
    ) {
      await sendCustomerOrderPush(
        cancelledOrderToNotify.customerId,
        cancelledOrderToNotify.orderId,
        "cancelled",
      );
    }

    return {
      cancelled: true,
      order: cancelledOrder,
      payment: updatedPayment,
    };
  } finally {
    await session.endSession();
  }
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
    outletId: string,
  ) => {
    if (!outletId?.trim()) {
      throw new Error("Outlet is required");
    }

    let order = await Order.findOne({
      orderId: orderId.trim(),
      outletId: outletId.trim(),
    });

    if (!order) {
      throw new Error(
        `Order "${orderId}" not found in this outlet`,
      );
    }
    const validatedOrder = order;

    assertOrderStatusTransition(
      order.orderStatus as OrderStatus,
      status,
    );

    if (
      status === "cancelled" &&
      order.source === "customer_app" &&
      Boolean(order.phoneNumberOffer?.offerId) &&
      order.paymentStatus !== "paid"
    ) {
      // Route only unpaid customer orders carrying an offer through the
      // transactional cancellation path so both phone and device reservations
      // are released together. Other existing status paths remain unchanged.
      const result = await cancelAdminOrder(
        orderId,
        outletId,
        "Cancelled by staff",
      );
      return result.order;
    }

    if (
      status === "completed" &&
      order.paymentMethod === "cash" &&
      order.source === "customer_app" &&
      order.paymentStatus !== "paid"
    ) {
      throw new Error(
        "Customer COD payment must be collected before order completion",
      );
    }

    const previousStatus = order.orderStatus;
    const transitionAt = new Date();

    const applyStatusFields = (target: InstanceType<typeof Order>) => {
      target.orderStatus = status;
      if (
        previousStatus !== status &&
        (status === "confirmed" || status === "preparing") &&
        !target.preparingAt
      ) {
        // Old confirmed/preparing records have no historical preparingAt;
        // keep their createdAt fallback stable instead of re-ranking them now.
        target.preparingAt = previousStatus === "confirmed"
          ? target.createdAt ?? transitionAt
          : transitionAt;
      }
      if (status === "completed" && !target.completedAt) target.completedAt = transitionAt;
      if (status === "cancelled" && !target.cancelledAt) target.cancelledAt = transitionAt;
    };

    const firstCustomerCompletion =
      previousStatus !== "completed" &&
      status === "completed" &&
      order.source === "customer_app";

    if (status === "cancelled" && order.source === "customer_app") {
      // Customer App cancellation and its terminal alert event must commit
      // atomically. Other order status paths retain their existing write path.
      const session = await mongoose.startSession();
      try {
        await session.withTransaction(async () => {
          const current = await Order.findOne({ orderId: validatedOrder.orderId, outletId: validatedOrder.outletId }).session(session);
          if (!current) throw new Error(`Order "${orderId}" not found in this outlet`);
          assertOrderStatusTransition(current.orderStatus as OrderStatus, status);
          current.orderStatus = status;
          if (!current.cancelledAt) current.cancelledAt = transitionAt;
          await current.save({ session });
          await createTerminalAlertOutboxInSession(current, "CANCELLED", session);
          order = current;
        });
      } finally {
        await session.endSession();
      }
      void enqueueTerminalAlertOutbox(String(order._id))
        .catch((error) => console.error("[ORDER_ALERT_OUTBOX] status cancellation enqueue failed", error instanceof Error ? error.message : "unknown"));
    } else {
      applyStatusFields(order);
      if (firstCustomerCompletion) order.reviewNotificationPending = true;
      await order.save();
    }

    // Persist a review reminder for every successfully completed Customer App
    // order. This is isolated from order completion: an enqueue failure is
    // logged and never rolls back or changes the existing order response.
    if (firstCustomerCompletion) {
      try {
        await ensureReviewNotificationJob(order._id);
      } catch (reviewQueueError) {
        console.error(
          "[REVIEW_PUSH] Failed to persist review reminder job for order",
          order.orderId,
          reviewQueueError,
        );
      }
    }

    // Kitchen lifecycle is observed only after the existing operational write succeeds.
    // Dedicated analytics persistence is fire-and-forget and never changes the response.
    if (previousStatus !== status) {
      if (status === "preparing") {
        void observeKitchenOrderLifecycle(order, "preparing", transitionAt, {
          action: "preparing_started",
          previousStatus,
          newStatus: "preparing",
        });
      } else if (status === "ready") {
        void observeKitchenOrderLifecycle(order, "ready", transitionAt, {
          action: "ready",
          previousStatus,
          newStatus: "ready",
        });
      } else if (status === "delivery") {
        void observeKitchenOrderLifecycle(order, "handed_over", transitionAt, {
          action: "out_for_delivery",
          previousStatus,
          newStatus: "delivery",
        });
      } else if (status === "completed") {
        void observeKitchenOrderLifecycle(
          order,
          "customer_handover",
          order.completedAt ?? transitionAt,
          {
            action: "mark_complete",
            previousStatus,
            newStatus: "completed",
          },
        );
      }
    }

    // Post-success analytics observer is fire-and-forget and cannot affect the order write.
    if (status === "completed") void observeCustomerOrderFulfillment(order);

    if (order.source === "customer_app" && order.customerId) {
      if (
        status === "ready" ||
        status === "delivery" ||
        status === "completed" ||
        status === "cancelled"
      ) {
        await sendCustomerOrderPush(
          order.customerId,
          order.orderId,
          status === "ready"
            ? "ready"
            : status === "delivery"
              ? "delivery"
              : status === "completed"
                ? "completed"
                : "cancelled",
        );
      } else if (status === "preparing") {
        await sendCustomerOrderPush(
          order.customerId,
          order.orderId,
          "preparing",
        );
      }
    }

    return order;
  };

// ============================================================
// CANCEL CURRENT COUNTER ORDER
//
// Existing counter behavior preserved.
// ============================================================

export const cancelUnpaidOrder =
  async (
    orderId: string,
    outletId: string,
  ) => {
    if (!orderId) {
      throw new Error(
        "Order ID is required",
      );
    }

    if (
      !outletId ||
      !outletId.trim()
    ) {
      throw new Error(
        "Outlet is required",
      );
    }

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

          runValidators:
            true,
        },
      );

    if (order) {
      return order;
    }

    const existingOrder =
      await Order.findOne({
        orderId,
        outletId,
      });

    if (!existingOrder) {
      throw new Error(
        `Order "${orderId}" not found in this outlet`,
      );
    }

    if (
      existingOrder.paymentStatus ===
      "paid"
    ) {
      throw new Error(
        "Paid orders cannot be cancelled",
      );
    }

    if (
      existingOrder.orderStatus ===
      "cancelled"
    ) {
      throw new Error(
        "Order is already cancelled",
      );
    }

    throw new Error(
      "Only pending unpaid orders can be cancelled",
    );
  };
