import mongoose, {
  Document,
  Schema,
} from "mongoose";


// ============================================================
// ADMIN SESSION
// ============================================================

export interface IAdminSession
  extends Document {

  sessionId: string;

  adminId:
    mongoose.Types.ObjectId;

  expiresAt: Date;

  createdAt: Date;

  updatedAt: Date;
}


// ============================================================
// SCHEMA
// ============================================================

const adminSessionSchema =
  new Schema<IAdminSession>(
    {

      sessionId: {

        type: String,

        required: true,

        unique: true,

        index: true,

      },


      adminId: {

        type:
          Schema.Types.ObjectId,

        ref: "AdminUser",

        required: true,

        index: true,

      },


      expiresAt: {

        type: Date,

        required: true,

      },

    },

    {

      timestamps: true,

    }
  );


// ============================================================
// TTL INDEX
//
// MongoDB automatically removes documents once expiresAt
// is reached.
//
// stale AdminSession records therefore do not remain forever.
// ============================================================

adminSessionSchema.index(
  {
    expiresAt: 1,
  },
  {
    expireAfterSeconds: 0,
  }
);


// ============================================================
// MODEL
// ============================================================

export const AdminSession =
  mongoose.model<IAdminSession>(
    "AdminSession",
    adminSessionSchema
  );