import mongoose, { Document, Model, Schema } from "mongoose";

export interface IPhoneNumberOfferDeviceUsage extends Document {
  offerId: mongoose.Types.ObjectId;
  deviceIdentityHash: string;
  /** Audit reference only; the device lock does not depend on this account. */
  customerId?: mongoose.Types.ObjectId | null;
  orderId: mongoose.Types.ObjectId;
  orderReference: string;
  status: "redeemed";
  redeemedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<IPhoneNumberOfferDeviceUsage>({
  offerId: { type: Schema.Types.ObjectId, ref: "PhoneNumberOffer", required: true },
  deviceIdentityHash: { type: String, required: true, minlength: 64, maxlength: 64, match: /^[a-f0-9]{64}$/ },
  customerId: { type: Schema.Types.ObjectId, ref: "Customer", default: null },
  orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
  orderReference: { type: String, required: true, trim: true },
  status: { type: String, enum: ["redeemed"], default: "redeemed", required: true },
  redeemedAt: { type: Date, required: true, default: Date.now },
}, {
  timestamps: true,
  collection: "phone_number_offer_device_usage",
});

schema.index(
  { offerId: 1, deviceIdentityHash: 1 },
  { unique: true, name: "phone_offer_device_usage_unique" },
);
schema.index(
  { offerId: 1, orderId: 1 },
  { name: "phone_offer_device_usage_order" },
);

export const PhoneNumberOfferDeviceUsage: Model<IPhoneNumberOfferDeviceUsage> =
  mongoose.models.PhoneNumberOfferDeviceUsage ??
  mongoose.model<IPhoneNumberOfferDeviceUsage>("PhoneNumberOfferDeviceUsage", schema);
