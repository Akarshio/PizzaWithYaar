import mongoose, {Schema, type Document, type Model} from 'mongoose';

export interface IOrderAnalyticsAttribution extends Document {
  orderObjectId: mongoose.Types.ObjectId;
  orderId: string;
  analyticsSessionId: string;
  anonymousId: string;
  checkoutAttemptId?: string;
  paymentAttemptId?: string;
  customerId: mongoose.Types.ObjectId;
  outletId: mongoose.Types.ObjectId;
  source: 'customer_app';
  fulfillmentMode: 'delivery' | 'takeaway';
  paymentMethod: 'cash' | 'upi';
  placedAt: Date;
  fulfilledAt?: Date | null;
  platform: 'android' | 'ios';
  appVersion: string;
  createdAt: Date;
  updatedAt: Date;
}

const attributionSchema = new Schema<IOrderAnalyticsAttribution>({
  orderObjectId: {type: Schema.Types.ObjectId, ref: 'Order', required: true, unique: true},
  orderId: {type: String, required: true, unique: true, trim: true},
  analyticsSessionId: {type: String, required: true, index: true},
  anonymousId: {type: String, required: true, index: true},
  checkoutAttemptId: {type: String, trim: true, maxlength: 64},
  paymentAttemptId: {type: String, trim: true, maxlength: 180},
  customerId: {type: Schema.Types.ObjectId, ref: 'Customer', required: true, index: true},
  outletId: {type: Schema.Types.ObjectId, ref: 'Outlet', required: true, index: true},
  source: {type: String, enum: ['customer_app'], required: true},
  fulfillmentMode: {type: String, enum: ['delivery', 'takeaway'], required: true},
  paymentMethod: {type: String, enum: ['cash', 'upi'], required: true},
  placedAt: {type: Date, required: true, index: true},
  fulfilledAt: {type: Date, default: null, index: true},
  platform: {type: String, enum: ['android', 'ios'], required: true},
  appVersion: {type: String, required: true, trim: true, maxlength: 80},
}, {timestamps: true});

attributionSchema.index({outletId: 1, placedAt: 1}, {name: 'order_analytics_outlet_placed_idx'});
attributionSchema.index({outletId: 1, fulfilledAt: 1}, {name: 'order_analytics_outlet_fulfilled_idx'});

const OrderAnalyticsAttribution: Model<IOrderAnalyticsAttribution> =
  mongoose.models.OrderAnalyticsAttribution as Model<IOrderAnalyticsAttribution> ||
  mongoose.model<IOrderAnalyticsAttribution>('OrderAnalyticsAttribution', attributionSchema);

export default OrderAnalyticsAttribution;
