import mongoose, {
  Document,
  Schema,
} from "mongoose";

// ============================================================
// ORDER ITEM
// ============================================================

export interface IOrderItem {
  itemId: mongoose.Types.ObjectId;
  name: string;
  variant: string;
  quantity: number;
  unitPrice: number;

  addons: {
    addonId: mongoose.Types.ObjectId;
    name: string;
    price: number;
    quantity: number;
  }[];

  itemTotal: number;

  promotionReward?: {
    collectionId: string;
    promotionId: string;
    collectionName: string;
    promotionName: string;
    promotionType: string;
    label: string;
  };
}

// ============================================================
// ORDER OFFER
// ============================================================

export interface IOrderOffer {
  offerId: mongoose.Types.ObjectId;
  name: string;
  discountType:
    | "flat"
    | "percentage";
  discountValue: number;
}

export type OrderCollectionPromotionUsageScope = "customer" | "day" | "campaign";

export interface IOrderCollectionPromotionUsageReservation {
  scope: OrderCollectionPromotionUsageScope;
  scopeKey: string;
}

export interface IOrderCollectionPromotion {
  collectionId: string;
  promotionId: string;
  collectionName: string;
  promotionName: string;
  promotionType: string;
  label: string;
  discount: number;
  usageReservations?: IOrderCollectionPromotionUsageReservation[];
}

export interface IOrderCoupon {
  couponId: mongoose.Types.ObjectId;
  code: string;
  name: string;
  type: "new_user" | "normal";
  discountType:
    | "flat"
    | "percentage";
  discountValue: number;
  discount: number;
}

export interface IOrderPhoneNumberOffer {
  offerId: mongoose.Types.ObjectId;
  name: string;
  discountPercent: number;
  eligibleSubtotal: number;
  discount: number;
}

// ============================================================
// ORDER SOURCE
// ============================================================

export type OrderSource =
  | "pwy_agent"
  | "counter"
  | "customer_app";

// ============================================================
// DELIVERY ADDRESS SNAPSHOT
// ============================================================

export interface IOrderDeliveryAddress {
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

// ============================================================
// ORDER STATUS
// ============================================================

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "ready"
  | "delivery"
  | "completed"
  | "cancelled";

// ============================================================
// ORDER
// ============================================================

export interface IOrder
  extends Document {
  orderId: string;

  outletId: mongoose.Types.ObjectId;

  // ----------------------------------------------------------
  // CUSTOMER ORDER FIELDS
  // ----------------------------------------------------------

  customerId?: mongoose.Types.ObjectId;

  customerPhone?: string;

  source?: OrderSource;

  fulfillmentType?:
    "dine_in" | "delivery" | "takeaway";

  deliveryAddress?:
    IOrderDeliveryAddress;

  customerCancellationDeadlineAt?:
    Date | null;

  cancelledAt?:
    Date | null;

  cancellationReason?:
    string | null;

  // ----------------------------------------------------------
  // ORDER ITEMS
  // ----------------------------------------------------------

  items: IOrderItem[];

  // ----------------------------------------------------------
  // PRICING
  // ----------------------------------------------------------

  subtotal: number;

  offer?: IOrderOffer | null;

  coupon?: IOrderCoupon | null;

  phoneNumberOffer?: IOrderPhoneNumberOffer | null;

  collectionPromotions?: IOrderCollectionPromotion[];

  discount: number;
  deliveryCharge: number;

  total: number;

  // ----------------------------------------------------------
  // PAYMENT
  // ----------------------------------------------------------

  paymentMethod:
    | "upi"
    | "cash"
    | "pending";

  paymentStatus:
    | "pending"
    | "paid"
    | "failed";

  // ----------------------------------------------------------
  // ORDER STATUS
  // ----------------------------------------------------------

  orderStatus: OrderStatus;

  // ----------------------------------------------------------
  // ACCEPTANCE
  // ----------------------------------------------------------

  // Exactly one staff member can accept
  // an incoming order.
  acceptedBy?: string | null;

  acceptedAt?: Date | null;
  /** Server timestamp when the order first entered the Restaurant App Preparing queue. */
  preparingAt?: Date | null;
  completedAt?: Date | null;
  /** Durable outbox marker so a review reminder can be recreated after a process crash. */
  reviewNotificationPending?: boolean;

  // ----------------------------------------------------------
  // TIMESTAMPS
  // ----------------------------------------------------------

  createdAt: Date;
  updatedAt: Date;
}

// ============================================================
// ORDER ITEM SCHEMA
// ============================================================

const orderItemSchema =
  new Schema<IOrderItem>(
    {
      itemId: {
        type: Schema.Types.ObjectId,
        ref: "MenuItem",
        required: true,
      },

      name: {
        type: String,
        required: true,
      },

      variant: {
        type: String,
        required: true,
      },

      quantity: {
        type: Number,
        required: true,
        min: 1,
      },

      unitPrice: {
        type: Number,
        required: true,
        min: 0,
      },

      addons: [
        {
          addonId: {
            type: Schema.Types.ObjectId,
            ref: "AddOn",
            required: true,
          },

          name: {
            type: String,
            required: true,
          },

          price: {
            type: Number,
            required: true,
            min: 0,
          },

          quantity: {
            type: Number,
            required: true,
            min: 1,
          },
        },
      ],

      itemTotal: {
        type: Number,
        required: true,
        min: 0,
      },

      promotionReward: {
        type: new Schema(
          {
            collectionId: { type: String, required: true },
            promotionId: { type: String, required: true },
            collectionName: { type: String, required: true },
            promotionName: { type: String, required: true },
            promotionType: { type: String, required: true },
            label: { type: String, required: true },
          },
          { _id: false },
        ),
        default: undefined,
      },
    },
    {
      _id: false,
    },
  );

// ============================================================
// ORDER OFFER SCHEMA
// ============================================================

const orderCouponSchema =
  new Schema<IOrderCoupon>(
    {
      couponId: {
        type: Schema.Types.ObjectId,
        ref: "CustomerCoupon",
        required: true,
      },
      code: {
        type: String,
        required: true,
        trim: true,
        uppercase: true,
      },
      name: {
        type: String,
        required: true,
        trim: true,
      },
      type: {
        type: String,
        enum: ["new_user", "normal"],
        required: true,
      },
      discountType: {
        type: String,
        enum: ["flat", "percentage"],
        required: true,
      },
      discountValue: {
        type: Number,
        required: true,
        min: 0,
      },
      discount: {
        type: Number,
        required: true,
        min: 0,
      },
    },
    { _id: false },
  );

const orderPhoneNumberOfferSchema =
  new Schema<IOrderPhoneNumberOffer>(
    {
      offerId: { type: Schema.Types.ObjectId, ref: "PhoneNumberOffer", required: true },
      name: { type: String, required: true, trim: true },
      discountPercent: { type: Number, required: true, min: 0 },
      eligibleSubtotal: { type: Number, required: true, min: 0 },
      discount: { type: Number, required: true, min: 0 },
    },
    { _id: false },
  );

// ============================================================
// ORDER OFFER SCHEMA
// ============================================================

const orderOfferSchema =
  new Schema<IOrderOffer>(
    {
      offerId: {
        type: Schema.Types.ObjectId,
        ref: "Offer",
        required: true,
      },

      name: {
        type: String,
        required: true,
      },

      discountType: {
        type: String,
        enum: [
          "flat",
          "percentage",
        ],
        required: true,
      },

      discountValue: {
        type: Number,
        required: true,
        min: 0,
      },
    },
    {
      _id: false,
    },
  );

// ============================================================
// DELIVERY ADDRESS SNAPSHOT SCHEMA
// ============================================================

const orderDeliveryAddressSchema =
  new Schema<IOrderDeliveryAddress>(
    {
      receiverName: {
        type: String,
        required: true,
        trim: true,
      },

      receiverPhone: {
        type: String,
        required: true,
        trim: true,
      },

      addressLine1: {
        type: String,
        required: true,
        trim: true,
      },

      addressLine2: {
        type: String,
        trim: true,
        default: undefined,
      },

      landmark: {
        type: String,
        trim: true,
        default: undefined,
      },

      city: {
        type: String,
        required: true,
        trim: true,
      },

      state: {
        type: String,
        required: true,
        trim: true,
      },

      pincode: {
        type: String,
        required: true,
        trim: true,
        match: /^\d{6}$/,
      },

      latitude: {
        type: Number,
        required: true,
        min: -90,
        max: 90,
      },

      longitude: {
        type: Number,
        required: true,
        min: -180,
        max: 180,
      },

      deliveryLocationUrl: {
        type: String,
        required: true,
        trim: true,
      },
    },
    {
      _id: false,
    },
  );

// ============================================================
// ORDER SCHEMA
// ============================================================

const orderSchema =
  new Schema<IOrder>(
    {
      // --------------------------------------------------------
      // ORDER ID
      // --------------------------------------------------------

      orderId: {
        type: String,
        required: true,
        unique: true,
        index: true,
      },

      // --------------------------------------------------------
      // OUTLET
      // --------------------------------------------------------

      outletId: {
        type: Schema.Types.ObjectId,
        ref: "Outlet",
        required: true,
        index: true,
      },

      // --------------------------------------------------------
      // CUSTOMER
      // --------------------------------------------------------

      customerId: {
        type: Schema.Types.ObjectId,
        ref: "Customer",
        default: undefined,
        index: true,
      },

      customerPhone: {
        type: String,
        trim: true,
        default: undefined,
      },

      // --------------------------------------------------------
      // ORDER SOURCE
      // --------------------------------------------------------

      source: {
        type: String,
        enum: [
          "pwy_agent",
          "counter",
          "customer_app",
        ],
        default: undefined,
        index: true,
      },

      fulfillmentType: {
        type: String,
        enum: [
          "dine_in",
          "delivery",
          "takeaway",
        ],
        default: undefined,
        index: true,
      },

      // --------------------------------------------------------
      // DELIVERY ADDRESS SNAPSHOT
      // --------------------------------------------------------

      deliveryAddress: {
        type:
          orderDeliveryAddressSchema,
        default: undefined,
      },

      // --------------------------------------------------------
      // CUSTOMER CANCELLATION DEADLINE
      // --------------------------------------------------------

      customerCancellationDeadlineAt: {
        type: Date,
        default: null,
        index: true,
      },

      cancelledAt: {
        type: Date,
        default: null,
        index: true,
      },

      cancellationReason: {
        type: String,
        default: null,
        trim: true,
      },

      // --------------------------------------------------------
      // ITEMS
      // --------------------------------------------------------

      items: {
        type: [
          orderItemSchema,
        ],
        required: true,
      },

      // --------------------------------------------------------
      // PRICING
      // --------------------------------------------------------

      subtotal: {
        type: Number,
        required: true,
        min: 0,
      },

      offer: {
        type: orderOfferSchema,
        default: null,
      },

      coupon: {
        type: orderCouponSchema,
        default: null,
      },

      phoneNumberOffer: {
        type: orderPhoneNumberOfferSchema,
        default: null,
      },

      collectionPromotions: {
        type: [
          new Schema(
            {
              collectionId: { type: String, required: true },
              promotionId: { type: String, required: true },
              collectionName: { type: String, required: true },
              promotionName: { type: String, required: true },
              promotionType: { type: String, required: true },
              label: { type: String, required: true },
              discount: { type: Number, required: true, min: 0 },
              usageReservations: {
                type: [
                  new Schema(
                    {
                      scope: {
                        type: String,
                        enum: ["customer", "day", "campaign"],
                        required: true,
                      },
                      scopeKey: { type: String, required: true },
                    },
                    { _id: false },
                  ),
                ],
                default: undefined,
              },
            },
            { _id: false },
          ),
        ],
        default: undefined,
      },

      discount: {
        type: Number,
        default: 0,
        min: 0,
      },

      deliveryCharge: {
        type: Number,
        default: 0,
        min: 0,
      },

      total: {
        type: Number,
        required: true,
        min: 0,
      },

      // --------------------------------------------------------
      // PAYMENT METHOD
      // --------------------------------------------------------

      paymentMethod: {
        type: String,
        enum: [
          "upi",
          "cash",
          "pending",
        ],
        default: "pending",
      },

      // --------------------------------------------------------
      // PAYMENT STATUS
      // --------------------------------------------------------

      paymentStatus: {
        type: String,
        enum: [
          "pending",
          "paid",
          "failed",
        ],
        default: "pending",
      },

      // --------------------------------------------------------
      // ORDER STATUS
      // --------------------------------------------------------

      orderStatus: {
        type: String,
        enum: [
          "pending",
          "confirmed",
          "preparing",
          "ready",
          "delivery",
          "completed",
          "cancelled",
        ],
        default: "pending",
      },

      // --------------------------------------------------------
      // ACCEPTANCE
      // --------------------------------------------------------

      acceptedBy: {
        type: String,
        default: null,
      },

      acceptedAt: {
        type: Date,
        default: null,
      },
      preparingAt: {
        type: Date,
        default: null,
      },
      completedAt: {
        type: Date,
        default: null,
        index: true,
      },
      reviewNotificationPending: {
        type: Boolean,
        default: false,
        index: true,
        select: false,
      },
    },
    {
      timestamps: true,
    },
  );

// ============================================================
// INDEXES
// ============================================================

orderSchema.index({
  customerId: 1,
  createdAt: -1,
});

orderSchema.index({
  customerId: 1,
  orderStatus: 1,
  createdAt: -1,
});

orderSchema.index({
  source: 1,
  createdAt: -1,
});

orderSchema.index(
  { reviewNotificationPending: 1, completedAt: 1, _id: 1 },
  {
    name: "review_notification_pending_outbox_idx",
    partialFilterExpression: { reviewNotificationPending: true },
  },
);

// Optimized restaurant/admin order list indexes. These are based on the actual
// live-order status predicate and stable createdAt ordering.
orderSchema.index(
  { outletId: 1, orderStatus: 1, createdAt: -1, _id: -1 },
  { name: "outlet_order_live_created_idx" },
);
orderSchema.index(
  { outletId: 1, source: 1, paymentMethod: 1, paymentStatus: 1, orderStatus: 1, createdAt: -1, _id: -1 },
  { name: "outlet_customer_cod_incoming_idx" },
);
orderSchema.index(
  { outletId: 1, orderStatus: 1, completedAt: -1, _id: -1 },
  { name: "outlet_completed_history_event_idx" },
);
orderSchema.index(
  { outletId: 1, orderStatus: 1, cancelledAt: -1, _id: -1 },
  { name: "outlet_cancelled_history_event_idx" },
);
orderSchema.index(
  { outletId: 1, orderStatus: 1, createdAt: -1, _id: -1 },
  {
    name: "outlet_completed_history_created_fallback_idx",
    partialFilterExpression: { orderStatus: "completed", completedAt: null },
  },
);
orderSchema.index(
  { outletId: 1, orderStatus: 1, createdAt: -1, _id: -1 },
  {
    name: "outlet_cancelled_history_created_fallback_idx",
    partialFilterExpression: { orderStatus: "cancelled", cancelledAt: null },
  },
);

// Supports outlet-scoped live preparation queue lookups across all order sources.
orderSchema.index(
  { outletId: 1, orderStatus: 1, preparingAt: 1, createdAt: 1, _id: 1 },
  { name: "outlet_preparation_queue_idx" },
);

// Read-only My Feed reporting indexes (order creation-time counters).
orderSchema.index(
  { createdAt: -1 },
  { name: "my_feed_created_at_idx" },
);
orderSchema.index(
  { outletId: 1, createdAt: -1 },
  { name: "my_feed_outlet_created_at_idx" },
);

// ============================================================
// MODEL
// ============================================================

export const Order =
  mongoose.model<IOrder>(
    "Order",
    orderSchema,
  );