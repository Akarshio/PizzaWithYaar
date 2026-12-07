import mongoose, {Schema, type Document, type Types} from 'mongoose';

export interface IKitchenOrderLifecycle extends Document {
  orderObjectId: Types.ObjectId;
  orderId: string;
  outletId: Types.ObjectId;
  source: 'customer_app';
  fulfillmentType: 'delivery' | 'takeaway';
  orderCreatedAt: Date;
  preparingAt?: Date | null;
  readyAt?: Date | null;
  handedOverAt?: Date | null;
  customerHandoverAt?: Date | null;
  /** Operational completion is deliberately independent of customer handover. */
  completedAt?: Date | null;
}

const kitchenOrderLifecycleSchema = new Schema<IKitchenOrderLifecycle>(
  {
    orderObjectId: {type: Schema.Types.ObjectId, required: true},
    orderId: {type: String, required: true, trim: true},
    outletId: {type: Schema.Types.ObjectId, ref: 'Outlet', required: true},
    source: {type: String, enum: ['customer_app'], required: true},
    fulfillmentType: {type: String, enum: ['delivery', 'takeaway'], required: true},
    orderCreatedAt: {type: Date, required: true},
    preparingAt: {type: Date, default: null},
    readyAt: {type: Date, default: null},
    handedOverAt: {type: Date, default: null},
    customerHandoverAt: {type: Date, default: null},
    completedAt: {type: Date, default: null},
  },
  {timestamps: true, collection: 'kitchenorderlifecycles'},
);

kitchenOrderLifecycleSchema.index({orderObjectId: 1}, {unique: true, name: 'kitchen_lifecycle_order_unique'});
kitchenOrderLifecycleSchema.index(
  {outletId: 1, orderCreatedAt: -1, fulfillmentType: 1},
  {name: 'kitchen_lifecycle_outlet_created_mode_idx'},
);
kitchenOrderLifecycleSchema.index(
  {source: 1, orderCreatedAt: -1},
  {name: 'kitchen_lifecycle_source_created_idx'},
);

export const KitchenOrderLifecycle =
  mongoose.models.KitchenOrderLifecycle as mongoose.Model<IKitchenOrderLifecycle> ||
  mongoose.model<IKitchenOrderLifecycle>('KitchenOrderLifecycle', kitchenOrderLifecycleSchema);
