import mongoose, {
  Document,
  Schema,
} from "mongoose";


// ============================================================
// AUDIT ACTOR
//
// Admin action hone par ye fields identify karengi ki
// kis admin ne action perform kiya.
//
// Existing Counter / Agent logs ke liye ye fields optional hain.
// ============================================================

export interface AuditActor {

  adminId?: mongoose.Types.ObjectId;

  adminName?: string;

  adminEmail?: string;

  adminRole?:
    | "owner"
    | "manager";

}


// ============================================================
// AUDIT LOG DOCUMENT
// ============================================================

export interface IAuditLog
  extends Document {

  // ----------------------------------------------------------
  // ACTION
  // ----------------------------------------------------------

  action: string;


  // ----------------------------------------------------------
  // ACTOR
  //
  // Optional because existing payment/device logs do not
  // necessarily have an admin actor.
  // ----------------------------------------------------------

  adminId?:
    mongoose.Types.ObjectId;

  adminName?: string;

  adminEmail?: string;

  adminRole?:
    | "owner"
    | "manager";


  // ----------------------------------------------------------
  // TARGET
  // ----------------------------------------------------------

  targetType?: string;

  targetId?: string;


  // ----------------------------------------------------------
  // EXISTING ORDER / PAYMENT FIELDS
  // ----------------------------------------------------------

  orderId?: string;

  paymentId?:
    mongoose.Types.ObjectId;


  // ----------------------------------------------------------
  // DEVICE
  // ----------------------------------------------------------

  deviceId?: string;


  // ----------------------------------------------------------
  // DETAILS
  // ----------------------------------------------------------

  metadata?:
    Record<string, unknown>;


  // ----------------------------------------------------------
  // CREATED AT
  // ----------------------------------------------------------

  createdAt: Date;
}


// ============================================================
// SCHEMA
// ============================================================

const auditLogSchema =
  new Schema<IAuditLog>(

    {

      // ======================================================
      // ACTION
      // ======================================================

      action: {

        type: String,

        required: true,

        index: true,

      },


      // ======================================================
      // ADMIN ACTOR
      // ======================================================

      adminId: {

        type:
          Schema.Types.ObjectId,

        ref: "AdminUser",

        index: true,

      },


      adminName: {

        type: String,

      },


      adminEmail: {

        type: String,

      },


      adminRole: {

        type: String,

        enum: [
          "owner",
          "manager",
        ],

      },


      // ======================================================
      // TARGET
      // ======================================================

      targetType: {

        type: String,

        index: true,

      },


      targetId: {

        type: String,

        index: true,

      },


      // ======================================================
      // EXISTING ORDER
      // ======================================================

      orderId: {

        type: String,

        index: true,

      },


      // ======================================================
      // EXISTING PAYMENT
      // ======================================================

      paymentId: {

        type:
          Schema.Types.ObjectId,

        ref: "Payment",

        index: true,

      },


      // ======================================================
      // DEVICE
      // ======================================================

      deviceId: {

        type: String,

      },


      // ======================================================
      // METADATA
      // ======================================================

      metadata: {

        type:
          Schema.Types.Mixed,

      },

    },

    {

      timestamps: {

        createdAt: true,

        updatedAt: false,

      },

    }

  );


// ============================================================
// INDEXES
// ============================================================

auditLogSchema.index({

  createdAt: -1,

});


// ============================================================
// MODEL
// ============================================================

export const AuditLog =
  mongoose.model<IAuditLog>(
    "AuditLog",
    auditLogSchema
  );