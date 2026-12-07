import mongoose, {Schema, type Document, type Types} from 'mongoose';

export type KitchenOrderStatus =
  | 'pending'
  | 'confirmed'
  | 'preparing'
  | 'ready'
  | 'delivery'
  | 'completed'
  | 'cancelled';

export type KitchenOrderAction =
  | 'preparing_started'
  | 'ready'
  | 'out_for_delivery'
  | 'cash_collect'
  | 'mark_complete'
  | 'order_completed';

export interface IKitchenOrderStatusHistory extends Document {
  orderObjectId: Types.ObjectId;
  orderId: string;
  outletId: Types.ObjectId;
  source: 'customer_app';
  fulfillmentType: 'delivery' | 'takeaway';
  previousStatus?: KitchenOrderStatus | null;
  newStatus: KitchenOrderStatus;
  action: KitchenOrderAction;
  occurredAt: Date;
}

const kitchenOrderStatusHistorySchema = new Schema<IKitchenOrderStatusHistory>(
  {
    orderObjectId: {type: Schema.Types.ObjectId, required: true},
    orderId: {type: String, required: true, trim: true},
    outletId: {type: Schema.Types.ObjectId, ref: 'Outlet', required: true},
    source: {type: String, enum: ['customer_app'], required: true},
    fulfillmentType: {type: String, enum: ['delivery', 'takeaway'], required: true},
    previousStatus: {
      type: String,
      enum: ['pending', 'confirmed', 'preparing', 'ready', 'delivery', 'completed', 'cancelled'],
      default: null,
    },
    newStatus: {
      type: String,
      enum: ['pending', 'confirmed', 'preparing', 'ready', 'delivery', 'completed', 'cancelled'],
      required: true,
    },
    action: {
      type: String,
      enum: ['preparing_started', 'ready', 'out_for_delivery', 'cash_collect', 'mark_complete', 'order_completed'],
      required: true,
    },
    occurredAt: {type: Date, required: true},
  },
  {
    timestamps: {createdAt: true, updatedAt: false},
    collection: 'kitchenorderstatushistories',
    versionKey: false,
  },
);

// The same successful action callback can be observed more than once. The
// original order/action/server timestamp tuple is retained exactly once.
kitchenOrderStatusHistorySchema.index(
  {orderObjectId: 1, action: 1, occurredAt: 1},
  {unique: true, name: 'kitchen_status_history_action_unique'},
);
kitchenOrderStatusHistorySchema.index(
  {outletId: 1, occurredAt: -1, fulfillmentType: 1},
  {name: 'kitchen_status_history_outlet_time_idx'},
);
kitchenOrderStatusHistorySchema.index(
  {orderObjectId: 1, occurredAt: 1},
  {name: 'kitchen_status_history_order_time_idx'},
);

export const KitchenOrderStatusHistory =
  mongoose.models.KitchenOrderStatusHistory as mongoose.Model<IKitchenOrderStatusHistory> ||
  mongoose.model<IKitchenOrderStatusHistory>('KitchenOrderStatusHistory', kitchenOrderStatusHistorySchema);
