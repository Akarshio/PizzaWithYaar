import mongoose, { Document, Model, Schema } from "mongoose";

export interface IPhoneNumberOfferCustomerUsage extends Document {
  offerId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  usedCount: number;
  lastOrderId?: string | null;
  lastUsedAt?: Date | null;
}

const schema = new Schema<IPhoneNumberOfferCustomerUsage>({
  offerId: { type: Schema.Types.ObjectId, ref: "PhoneNumberOffer", required: true },
  customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
  usedCount: { type: Number, min: 0, default: 0 },
  lastOrderId: { type: String, default: null },
  lastUsedAt: { type: Date, default: null },
}, { timestamps: true, collection: "phone_number_offer_customer_usage" });

schema.index({ offerId: 1, customerId: 1 }, { unique: true, name: "phone_offer_customer_usage_unique" });

export const PhoneNumberOfferCustomerUsage: Model<IPhoneNumberOfferCustomerUsage> =
  mongoose.models.PhoneNumberOfferCustomerUsage ?? mongoose.model<IPhoneNumberOfferCustomerUsage>("PhoneNumberOfferCustomerUsage", schema);
