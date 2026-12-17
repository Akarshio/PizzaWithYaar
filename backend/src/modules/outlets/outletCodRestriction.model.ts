import mongoose, { Document, Model, Schema, Types } from "mongoose";

export interface IOutletCodRestrictionSchedule {
  _id: Types.ObjectId;
  enabled: boolean;
  startAt: Date;
  endAt: Date;
  reason?: string;
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
  manuallyDeactivatedAt?: Date | null;
  manuallyDeactivatedBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface IOutletCodRestriction extends Document {
  outletId: Types.ObjectId;
  schedules: IOutletCodRestrictionSchedule[];
  createdBy: Types.ObjectId;
  updatedBy: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const outletCodRestrictionScheduleSchema = new Schema<IOutletCodRestrictionSchedule>(
  {
    enabled: {
      type: Boolean,
      default: true,
      required: true,
      index: true,
    },
    startAt: {
      type: Date,
      required: true,
    },
    endAt: {
      type: Date,
      required: true,
    },
    reason: {
      type: String,
      trim: true,
      maxlength: 500,
      default: "",
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "AdminUser",
      required: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "AdminUser",
      required: true,
    },
    manuallyDeactivatedAt: {
      type: Date,
      default: null,
    },
    manuallyDeactivatedBy: {
      type: Schema.Types.ObjectId,
      ref: "AdminUser",
      default: null,
    },
  },
  {
    _id: true,
    timestamps: true,
  },
);

const outletCodRestrictionSchema = new Schema<IOutletCodRestriction>(
  {
    outletId: {
      type: Schema.Types.ObjectId,
      ref: "Outlet",
      required: true,
      unique: true,
      index: true,
    },
    schedules: {
      type: [outletCodRestrictionScheduleSchema],
      default: [],
    },
    createdBy: {
      type: Schema.Types.ObjectId,
      ref: "AdminUser",
      required: true,
    },
    updatedBy: {
      type: Schema.Types.ObjectId,
      ref: "AdminUser",
      required: true,
    },
  },
  {
    timestamps: true,
    optimisticConcurrency: true,
  },
);

outletCodRestrictionSchema.index({ outletId: 1, "schedules.startAt": 1, "schedules.endAt": 1 });

export const OutletCodRestriction: Model<IOutletCodRestriction> =
  mongoose.models.OutletCodRestriction ??
  mongoose.model<IOutletCodRestriction>(
    "OutletCodRestriction",
    outletCodRestrictionSchema,
  );

export default OutletCodRestriction;
