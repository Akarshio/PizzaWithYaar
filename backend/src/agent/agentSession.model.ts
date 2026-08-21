import mongoose, { Document, Schema } from "mongoose";

export interface IAgentCartItem {
  itemName: string;
  variant: string;
  quantity: number;

  addons?: {
    name: string;
    quantity?: number;
  }[];
}

export interface IAgentMessage {
  role: "user" | "assistant";
  text: string;
  createdAt: Date;
}

export interface IAgentSession extends Document {
  sessionId: string;
  outletId: mongoose.Types.ObjectId;

  items: IAgentCartItem[];

  lastTotal?: number;

  // Final order created from this session
  orderId?: string;

  // Conversation history
  messages: IAgentMessage[];

  status: "active" | "completed" | "cancelled";

  createdAt: Date;
  updatedAt: Date;
}

const cartAddonSchema = new Schema(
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

const cartItemSchema = new Schema(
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
      type: [cartAddonSchema],
      default: [],
    },
  },
  {
    _id: false,
  }
);

const agentMessageSchema = new Schema(
  {
    role: {
      type: String,
      enum: ["user", "assistant"],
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

const agentSessionSchema = new Schema<IAgentSession>(
  {
    sessionId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },

    items: {
      type: [cartItemSchema],
      default: [],
    },

    lastTotal: {
      type: Number,
      min: 0,
    },

    orderId: {
      type: String,
      index: true,
    },

    messages: {
      type: [agentMessageSchema],
      default: [],
    },

    status: {
      type: String,
      enum: ["active", "completed", "cancelled"],
      default: "active",
    },
  },
  {
    timestamps: true,
  }
);

export const AgentSession =
  mongoose.model<IAgentSession>(
    "AgentSession",
    agentSessionSchema
  );