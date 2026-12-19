import mongoose, { Document, Model, Schema } from "mongoose";
import type {
  PhoneNumberOfferAudience,
  PhoneNumberOfferCalculationMode,
  PhoneNumberOfferFulfillment,
  PhoneNumberOfferScope,
  PhoneNumberOfferSegment,
  PhoneNumberOfferWeekday,
} from "./phone-number-offer.rules.js";

export interface IPhoneNumberOffer extends Document {
  name: string;
  description: string;
  active: boolean;
  scope: PhoneNumberOfferScope;
  outletId?: mongoose.Types.ObjectId | null;
  calculationMode: PhoneNumberOfferCalculationMode;
  divisor?: number | null;
  selectedProducts: mongoose.Types.ObjectId[];
  excludedProducts: mongoose.Types.ObjectId[];
  selectedProductKeys: string[];
  excludedProductKeys: string[];
  selectedCategories: string[];
  excludedCategories: string[];
  minEligibleOrderValue: number;
  maxEligibleOrderValue?: number | null;
  audience: PhoneNumberOfferAudience;
  audienceSegment?: PhoneNumberOfferSegment | null;
  totalUsageLimit?: number | null;
  usedCount: number;
  perCustomerLimit?: number | null;
  deviceRedemptionRestriction: boolean;
  weekdays: PhoneNumberOfferWeekday[];
  startDate: string;
  endDate: string;
  dailyStartTime: string;
  dailyEndTime: string;
  timezone: "Asia/Kolkata";
  fulfillmentTypes: PhoneNumberOfferFulfillment[];
  pushNotificationTitle: string;
  pushNotificationBody: string;
  createdBy: mongoose.Types.ObjectId;
  updatedBy?: mongoose.Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<IPhoneNumberOffer>({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  description: { type: String, default: "", trim: true, maxlength: 500 },
  active: { type: Boolean, default: false },
  scope: { type: String, enum: ["specific_outlet", "all_outlets"], required: true },
  outletId: { type: Schema.Types.ObjectId, ref: "Outlet", default: null },
  calculationMode: { type: String, enum: ["direct", "divisor"], required: true },
  divisor: { type: Number, min: 1, default: null },
  selectedProducts: [{ type: Schema.Types.ObjectId, ref: "MenuItem" }],
  excludedProducts: [{ type: Schema.Types.ObjectId, ref: "MenuItem" }],
  selectedProductKeys: { type: [String], default: [] },
  excludedProductKeys: { type: [String], default: [] },
  selectedCategories: { type: [String], default: [] },
  excludedCategories: { type: [String], default: [] },
  minEligibleOrderValue: { type: Number, min: 0, default: 0 },
  maxEligibleOrderValue: { type: Number, min: 0, default: null },
  audience: { type: String, enum: ["all", "new_users", "existing_customers", "inactive_30d", "segment"], default: "all" },
  audienceSegment: { type: String, enum: ["never_ordered", "frequent", "high_value", null], default: null },
  totalUsageLimit: { type: Number, min: 1, default: null },
  usedCount: { type: Number, min: 0, default: 0 },
  perCustomerLimit: { type: Number, min: 1, default: null },
  deviceRedemptionRestriction: { type: Boolean, default: false },
  weekdays: { type: [String], enum: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"], default: ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"] },
  startDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  endDate: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  dailyStartTime: { type: String, required: true, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
  dailyEndTime: { type: String, required: true, match: /^(?:[01]\d|2[0-3]):[0-5]\d$/ },
  timezone: { type: String, enum: ["Asia/Kolkata"], default: "Asia/Kolkata" },
  fulfillmentTypes: { type: [String], enum: ["delivery", "takeaway"], default: ["delivery", "takeaway"] },
  pushNotificationTitle: { type: String, default: "", trim: true, maxlength: 80 },
  pushNotificationBody: { type: String, default: "", trim: true, maxlength: 240 },
  createdBy: { type: Schema.Types.ObjectId, ref: "AdminUser", required: true },
  updatedBy: { type: Schema.Types.ObjectId, ref: "AdminUser", default: null },
}, { timestamps: true, collection: "phone_number_offers" });

schema.index({ active: 1, scope: 1, outletId: 1, startDate: 1, endDate: 1 });

export const PhoneNumberOffer: Model<IPhoneNumberOffer> =
  mongoose.models.PhoneNumberOffer ?? mongoose.model<IPhoneNumberOffer>("PhoneNumberOffer", schema);
