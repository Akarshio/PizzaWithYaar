import mongoose, { Document, Schema } from "mongoose";

export interface ICashfreeWebhookEvent extends Document {
  eventKey: string;
  eventType: string;
  receivedAt: Date;
  processedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const schema = new Schema<ICashfreeWebhookEvent>(
  {
    eventKey: { type: String, required: true, unique: true, index: true, trim: true },
    eventType: { type: String, required: true, trim: true },
    receivedAt: { type: Date, required: true, index: true },
    processedAt: { type: Date, index: true },
  },
  { timestamps: true },
);

// Keep the idempotency ledger finite while covering normal webhook replay windows.
schema.index({ receivedAt: 1 }, { expireAfterSeconds: 30 * 24 * 60 * 60 });

export const CashfreeWebhookEvent = mongoose.model<ICashfreeWebhookEvent>(
  "CashfreeWebhookEvent",
  schema,
);
