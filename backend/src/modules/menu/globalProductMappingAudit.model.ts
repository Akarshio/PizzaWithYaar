import mongoose, { Document, Model, Schema } from "mongoose";

export interface IGlobalProductMappingAudit extends Document {
  menuItemId: mongoose.Types.ObjectId;
  outletId: mongoose.Types.ObjectId;
  menuItemName: string;
  previousGlobalProductKey: string;
  newGlobalProductKey: string;
  reason: string;
  adminId: string;
  createdAt: Date;
}

const globalProductMappingAuditSchema = new Schema<IGlobalProductMappingAudit>(
  {
    menuItemId: { type: Schema.Types.ObjectId, ref: "MenuItem", required: true },
    outletId: { type: Schema.Types.ObjectId, ref: "Outlet", required: true },
    menuItemName: { type: String, required: true, trim: true, maxlength: 120 },
    previousGlobalProductKey: { type: String, required: true, trim: true, lowercase: true, maxlength: 80 },
    newGlobalProductKey: { type: String, required: true, trim: true, lowercase: true, maxlength: 80 },
    reason: { type: String, required: true, trim: true, maxlength: 500 },
    adminId: { type: String, required: true, trim: true },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: "global_product_mapping_audits",
    versionKey: false,
  },
);

export const GlobalProductMappingAudit: Model<IGlobalProductMappingAudit> =
  mongoose.models.GlobalProductMappingAudit ??
  mongoose.model<IGlobalProductMappingAudit>(
    "GlobalProductMappingAudit",
    globalProductMappingAuditSchema,
  );
