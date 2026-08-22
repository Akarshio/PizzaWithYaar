import mongoose, {
  Document,
  Schema,
} from "mongoose";


// ============================================================
// AGENT CART ITEM
// ============================================================

export interface IAgentCartItem {
  itemName: string;

  variant: string;

  quantity: number;

  addons?: {
    name: string;
    quantity?: number;
  }[];
}


// ============================================================
// AGENT MESSAGE
// ============================================================

export interface IAgentMessage {
  role:
    | "user"
    | "assistant";

  text: string;

  createdAt: Date;
}


// ============================================================
// AGENT SESSION
// ============================================================

export interface IAgentSession
  extends Document {

  sessionId: string;

  outletId:
    mongoose.Types.ObjectId;

  items:
    IAgentCartItem[];

  lastTotal?: number;

  orderId?: string;

  messages:
    IAgentMessage[];

  status:
    | "active"
    | "completed"
    | "cancelled";

  createdAt: Date;

  updatedAt: Date;
}


// ============================================================
// CART ADDON SCHEMA
// ============================================================

const cartAddonSchema =
  new Schema(
    {
      name: {
        type: String,
        required: true,
        trim: true,
      },

      quantity: {
        type: Number,
        default: 1,
        min: 1,
      },
    },
    {
      _id: false,
    }
  );


// ============================================================
// CART ITEM SCHEMA
// ============================================================

const cartItemSchema =
  new Schema(
    {
      itemName: {
        type: String,
        required: true,
        trim: true,
      },

      variant: {
        type: String,
        required: true,
        trim: true,
      },

      quantity: {
        type: Number,
        required: true,
        min: 1,
      },

      addons: {
        type: [
          cartAddonSchema,
        ],
        default: [],
      },
    },
    {
      _id: false,
    }
  );


// ============================================================
// AGENT MESSAGE SCHEMA
// ============================================================

const agentMessageSchema =
  new Schema(
    {
      role: {
        type: String,
        enum: [
          "user",
          "assistant",
        ],
        required: true,
      },

      text: {
        type: String,
        required: true,
        trim: true,
      },

      createdAt: {
        type: Date,
        default: Date.now,
      },
    },
    {
      _id: false,
    }
  );


// ============================================================
// AGENT SESSION SCHEMA
// ============================================================

const agentSessionSchema =
  new Schema<IAgentSession>(
    {
      sessionId: {
        type: String,
        required: true,
        unique: true,
        index: true,
        trim: true,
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
      // CART
      // --------------------------------------------------------

      items: {
        type: [
          cartItemSchema,
        ],
        default: [],
      },

      // --------------------------------------------------------
      // LAST TOTAL
      // --------------------------------------------------------

      lastTotal: {
        type: Number,
        min: 0,
      },

      // --------------------------------------------------------
      // LINKED ORDER
      // --------------------------------------------------------

      orderId: {
        type: String,
        index: true,
      },

      // --------------------------------------------------------
      // CONVERSATION
      // --------------------------------------------------------

      messages: {
        type: [
          agentMessageSchema,
        ],
        default: [],
      },

      // --------------------------------------------------------
      // STATUS
      // --------------------------------------------------------

      status: {
        type: String,
        enum: [
          "active",
          "completed",
          "cancelled",
        ],
        default: "active",
        index: true,
      },
    },
    {
      timestamps: true,
    }
  );


// ============================================================
// MODEL
// ============================================================

export const AgentSession =
  mongoose.model<IAgentSession>(
    "AgentSession",
    agentSessionSchema
  );