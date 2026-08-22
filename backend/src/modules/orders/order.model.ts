import mongoose, {
  Document,
  Schema,
} from "mongoose";


// ============================================================
// ORDER ITEM
// ============================================================

export interface IOrderItem {
  itemId:
    mongoose.Types.ObjectId;

  name: string;

  variant: string;

  quantity: number;

  unitPrice: number;

  addons: {
    addonId:
      mongoose.Types.ObjectId;

    name: string;

    price: number;

    quantity: number;
  }[];

  itemTotal: number;
}


// ============================================================
// ORDER OFFER
// ============================================================

export interface IOrderOffer {
  offerId:
    mongoose.Types.ObjectId;

  name: string;

  discountType:
    | "flat"
    | "percentage";

  discountValue: number;
}


// ============================================================
// ORDER
// ============================================================

export interface IOrder
  extends Document {

  orderId: string;

  // Outlet that owns this order
  outletId:
    mongoose.Types.ObjectId;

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

  orderStatus:
    | "pending"
    | "confirmed"
    | "completed"
    | "cancelled";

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
        type:
          Schema.Types.ObjectId,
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
            type:
              Schema.Types.ObjectId,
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
    }
  );


// ============================================================
// ORDER OFFER SCHEMA
// ============================================================

const orderOfferSchema =
  new Schema<IOrderOffer>(
    {
      offerId: {
        type:
          Schema.Types.ObjectId,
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
    }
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
        type:
          Schema.Types.ObjectId,
        ref: "Outlet",
        required: true,
        index: true,
      },

      // --------------------------------------------------------
      // ITEMS
      // --------------------------------------------------------

      items: {
        type:
          [orderItemSchema],
        required: true,
      },

      // --------------------------------------------------------
      // SUBTOTAL
      // --------------------------------------------------------

      subtotal: {
        type: Number,
        required: true,
        min: 0,
      },

      // --------------------------------------------------------
      // OFFER
      // --------------------------------------------------------

      offer: {
        type:
          orderOfferSchema,
        default: null,
      },

      // --------------------------------------------------------
      // DISCOUNT
      // --------------------------------------------------------

      discount: {
        type: Number,
        default: 0,
        min: 0,
      },

      // --------------------------------------------------------
      // TOTAL
      // --------------------------------------------------------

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
          "completed",
          "cancelled",
        ],
        default: "pending",
      },
    },
    {
      timestamps: true,
    }
  );


// ============================================================
// MODEL
// ============================================================

export const Order =
  mongoose.model<IOrder>(
    "Order",
    orderSchema
  );