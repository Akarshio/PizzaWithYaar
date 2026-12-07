import mongoose, {Schema, type Document, type Model} from 'mongoose';

export const ANALYTICS_EVENT_NAMES = [
  'app_open',
  'home_impression',
  'banner_impression',
  'item_impression',
  'offer_impression',
  'menu_opened',
  'add_to_cart',
  'checkout_started',
  'order_placed',
  'order_fulfilled',
] as const;

export type AnalyticsEventName = typeof ANALYTICS_EVENT_NAMES[number];

export interface IAnalyticsEvent extends Document {
  schemaVersion: 1;
  eventId: string;
  dedupeKey?: string;
  eventName: AnalyticsEventName;
  occurredAt: Date;
  receivedAt: Date;
  analyticsSessionId: string;
  anonymousId: string;
  customerId?: mongoose.Types.ObjectId | null;
  source: 'customer_app';
  platform: 'android' | 'ios';
  appVersion: string;
  outletId?: mongoose.Types.ObjectId | null;
  properties: Record<string, unknown>;
  createdAt: Date;
}

const analyticsEventSchema = new Schema<IAnalyticsEvent>({
  schemaVersion: {type: Number, enum: [1], required: true},
  eventId: {type: String, required: true, unique: true, trim: true},
  dedupeKey: {type: String, trim: true, sparse: true, unique: true},
  eventName: {type: String, enum: ANALYTICS_EVENT_NAMES, required: true, index: true},
  occurredAt: {type: Date, required: true, index: true},
  receivedAt: {type: Date, required: true, default: Date.now, index: true},
  analyticsSessionId: {type: String, required: true, index: true},
  anonymousId: {type: String, required: true, index: true},
  customerId: {type: Schema.Types.ObjectId, ref: 'Customer', default: null, index: true},
  source: {type: String, enum: ['customer_app'], required: true},
  platform: {type: String, enum: ['android', 'ios'], required: true},
  appVersion: {type: String, required: true, trim: true, maxlength: 80},
  outletId: {type: Schema.Types.ObjectId, ref: 'Outlet', default: null, index: true},
  properties: {type: Schema.Types.Mixed, default: {}},
}, {timestamps: {createdAt: true, updatedAt: false}});

analyticsEventSchema.index({analyticsSessionId: 1, occurredAt: 1}, {name: 'analytics_event_session_time_idx'});
analyticsEventSchema.index({outletId: 1, occurredAt: 1, eventName: 1}, {name: 'analytics_event_outlet_time_idx'});
analyticsEventSchema.index({customerId: 1, occurredAt: 1}, {name: 'analytics_event_customer_time_idx'});

const AnalyticsEvent: Model<IAnalyticsEvent> = mongoose.models.AnalyticsEvent as Model<IAnalyticsEvent> ||
  mongoose.model<IAnalyticsEvent>('AnalyticsEvent', analyticsEventSchema);

export default AnalyticsEvent;
