import mongoose, {
  Document,
  Schema,
} from "mongoose";


// ============================================================
// ADMIN ROLES
// ============================================================

export type AdminRole =
  | "owner"
  | "manager";


// ============================================================
// ADMIN USER
// ============================================================

export interface IAdminUser
  extends Document {

  name: string;

  email: string;

  passwordHash: string;

  role: AdminRole;

  // Owner: null
  // Manager: assigned outlet is required.
  outletId?: mongoose.Types.ObjectId | null;

  active: boolean;

  createdAt: Date;

  updatedAt: Date;
}


// ============================================================
// SCHEMA
// ============================================================

const adminUserSchema =
  new Schema<IAdminUser>(
    {
      name: {
        type: String,
        required: true,
        trim: true,
      },

      email: {
        type: String,
        required: true,
        unique: true,
        index: true,
        lowercase: true,
        trim: true,
      },

      passwordHash: {
        type: String,
        required: true,
      },

      role: {
        type: String,
        enum: [
          "owner",
          "manager",
        ],
        required: true,
      },

      outletId: {
        type: Schema.Types.ObjectId,
        ref: "Outlet",
        index: true,
        default: null,
        required: function (this: IAdminUser) {
          return this.role === "manager";
        },
      },

      active: {
        type: Boolean,
        default: true,
      },
    },
    {
      timestamps: true,
    }
  );


// ============================================================
// MODEL
// ============================================================

export const AdminUser =
  mongoose.model<IAdminUser>(
    "AdminUser",
    adminUserSchema
  );