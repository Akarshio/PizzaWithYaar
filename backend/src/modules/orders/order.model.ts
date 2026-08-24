import mongoose, {
  Document,
  Schema,
} from "mongoose";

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
}

export interface IOrderOffer {
  offerId: mongoose.Types.ObjectId;
  name: string;
  discountType: "flat" | "percentage";
  discountValue: number;
}

export type OrderStatus =
  | "pending"
  | "confirmed"
  | "preparing"
  | "ready"
  | "delivery"
  | "completed"
  | "cancelled";

export interface IOrder extends Document {
  orderId: string;
  outletId: mongoose.Types.ObjectId;

  items: IOrderItem[];

  subtotal: number;

  offer?: IOrderOffer | null;

  discount: number;
  total: number;

  paymentMethod:
    | "upi"
    | "cash"
    | "pending";

  paymentStatus:
    | "pending"
    | "paid"
    | "failed";

  orderStatus: OrderStatus;

  // Exactly one staff member can accept an incoming order.
  acceptedBy?: string | null;
  acceptedAt?: Date | null;

  createdAt: Date;
  updatedAt: Date;
}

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
    },
    {
      _id: false,
    },
  );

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
        enum: ["flat", "percentage"],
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

const orderSchema =
  new Schema<IOrder>(
    {
      orderId: {
        type: String,
        required: true,
        unique: true,
        index: true,
      },

      outletId: {
        type: Schema.Types.ObjectId,
        ref: "Outlet",
        required: true,
        index: true,
      },

      items: {
        type: [orderItemSchema],
        required: true,
      },

      subtotal: {
        type: Number,
        required: true,
        min: 0,
      },

      offer: {
        type: orderOfferSchema,
        default: null,
      },

      discount: {
        type: Number,
        default: 0,
        min: 0,
      },

      total: {
        type: Number,
        required: true,
        min: 0,
      },

      paymentMethod: {
        type: String,
        enum: ["upi", "cash", "pending"],
        default: "pending",
      },

      paymentStatus: {
        type: String,
        enum: ["pending", "paid", "failed"],
        default: "pending",
      },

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

      acceptedBy: {
        type: String,
        default: null,
      },

      acceptedAt: {
        type: Date,
        default: null,
      },
    },
    {
      timestamps: true,
    },
  );

export const Order =
  mongoose.model<IOrder>(
    "Order",
    orderSchema,
  );