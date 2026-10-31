import mongoose, { Document, Model, Schema } from "mongoose";

export interface IPhoneNumberOfferRedemption extends Document {
  offerId: mongoose.Types.ObjectId;
  customerId: mongoose.Types.ObjectId;
  orderId: mongoose.Types.ObjectId;
  orderReference: string;
  discountPercent: number;
  eligibleSubtotal: number;
  discount: number;
  createdAt: Date;
}

const schema = new Schema<IPhoneNumberOfferRedemption>({
  offerId: { type: Schema.Types.ObjectId, ref: "PhoneNumberOffer", required: true },
  customerId: { type: Schema.Types.ObjectId, ref: "Customer", required: true },
  orderId: { type: Schema.Types.ObjectId, ref: "Order", required: true },
  orderReference: { type: String, required: true, trim: true },
  discountPercent: { type: Number, required: true, min: 0 },
  eligibleSubtotal: { type: Number, required: true, min: 0 },
  discount: { type: Number, required: true, min: 0 },
}, { timestamps: true, collection: "phone_number_offer_redemptions" });

schema.index({ offerId: 1, orderId: 1 }, { unique: true, name: "phone_offer_order_redemption_unique" });
schema.index({ offerId: 1, customerId: 1, createdAt: -1 });

export const PhoneNumberOfferRedemption: Model<IPhoneNumberOfferRedemption> =
  mongoose.models.PhoneNumberOfferRedemption ?? mongoose.model<IPhoneNumberOfferRedemption>("PhoneNumberOfferRedemption", schema);
