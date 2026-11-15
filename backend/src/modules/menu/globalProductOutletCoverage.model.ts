import mongoose, { Document, Model, Schema } from "mongoose";

export type GlobalProductOutletCoverageStatus = "not_sold" | "review_required" | "reactivation_review_required";
export type GlobalProductOutletCoverageAction = "confirmed_not_sold" | "reopened_for_mapping" | "invalidated_on_reactivation";

export interface IGlobalProductOutletCoverageHistoryEntry {
  action: GlobalProductOutletCoverageAction;
  reason: string;
  adminId: string;
  at: Date;
}

export interface IGlobalProductOutletCoverage extends Document<string> {
  _id: string;
  outletId: mongoose.Types.ObjectId;
  globalProductKey: string;
  status: GlobalProductOutletCoverageStatus;
  reason: string;
  confirmedBy: string;
  confirmedAt: Date;
  history: IGlobalProductOutletCoverageHistoryEntry[];
  createdAt: Date;
  updatedAt: Date;
}

const historySchema = new Schema<IGlobalProductOutletCoverageHistoryEntry>(
  {
    action: { type: String, enum: ["confirmed_not_sold", "reopened_for_mapping", "invalidated_on_reactivation"], required: true },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    adminId: { type: String, required: true, trim: true },
    at: { type: Date, required: true },
  },
  { _id: false },
);

const globalProductOutletCoverageSchema = new Schema<IGlobalProductOutletCoverage>(
  {
    // Deterministic key gives this collection a native unique _id without an
    // index migration: `${outletId}:${globalProductKey}`.
    _id: { type: String, required: true },
    outletId: { type: Schema.Types.ObjectId, ref: "Outlet", required: true },
    globalProductKey: { type: String, required: true, lowercase: true, trim: true, maxlength: 80 },
    status: { type: String, enum: ["not_sold", "review_required", "reactivation_review_required"], required: true },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    confirmedBy: { type: String, required: true, trim: true },
    confirmedAt: { type: Date, required: true },
    history: { type: [historySchema], default: [] },
  },
  { timestamps: true, collection: "global_product_outlet_coverage", versionKey: false },
);

export const GlobalProductOutletCoverage: Model<IGlobalProductOutletCoverage> =
  mongoose.models.GlobalProductOutletCoverage ??
  mongoose.model<IGlobalProductOutletCoverage>(
    "GlobalProductOutletCoverage",
    globalProductOutletCoverageSchema,
  );
