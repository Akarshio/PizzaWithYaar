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