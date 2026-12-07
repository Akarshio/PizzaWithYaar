import mongoose, {Schema, type Document, type Model} from 'mongoose';

export interface IAnalyticsSession extends Document {
  analyticsSessionId: string;
  anonymousId: string;
  customerId?: mongoose.Types.ObjectId | null;
  startedAt: Date;
  lastActivityAt: Date;
  source: 'customer_app';
  platform: 'android' | 'ios';
  appVersion: string;
  outletId?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const analyticsSessionSchema = new Schema<IAnalyticsSession>({
  analyticsSessionId: {type: String, required: true, unique: true, trim: true},
  anonymousId: {type: String, required: true, trim: true, index: true},
  customerId: {type: Schema.Types.ObjectId, ref: 'Customer', default: null, index: true},
  startedAt: {type: Date, required: true, index: true},
  lastActivityAt: {type: Date, required: true, index: true},
  source: {type: String, enum: ['customer_app'], required: true, default: 'customer_app'},
  platform: {type: String, enum: ['android', 'ios'], required: true},
  appVersion: {type: String, required: true, trim: true, maxlength: 80},
  outletId: {type: Schema.Types.ObjectId, ref: 'Outlet', default: null, index: true},
}, {timestamps: true});

analyticsSessionSchema.index({startedAt: 1, outletId: 1}, {name: 'analytics_session_start_outlet_idx'});
analyticsSessionSchema.index({anonymousId: 1, customerId: 1}, {name: 'analytics_session_identity_idx'});

const AnalyticsSession: Model<IAnalyticsSession> = mongoose.models.AnalyticsSession as Model<IAnalyticsSession> ||
  mongoose.model<IAnalyticsSession>('AnalyticsSession', analyticsSessionSchema);

export default AnalyticsSession;
