import {
  Document,
  Model,
  Schema,
  model,
  Types,
} from "mongoose";

export interface ICustomerSession
  extends Document {
  customerId: Types.ObjectId;
  refreshTokenHash: string;
  /** Stable OTP request identity for retry-safe session creation. */
  otpRequestId?: string;
  /** Purpose-limited HMAC of Android ANDROID_ID for restricted Phone Number Offers. */
  deviceIdentityHash?: string | null;
  /** Null explicitly marks a carried hash as unverified for the current refresh; undefined preserves legacy verified hashes. */
  deviceIdentityVerifiedAt?: Date | null;
  /** Deprecated legacy client identifier; never used for offer enforcement. */
  deviceId?: string;
  expiresAt: Date;
  revokedAt?: Date | null;
  lastUsedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const customerSessionSchema =
  new Schema<ICustomerSession>(
    {
      customerId: {
        type: Schema.Types.ObjectId,
        ref: "Customer",
        required: true,
        index: true,
      },

      refreshTokenHash: {
        type: String,
        required: true,
        unique: true,
        index: true,
      },

      otpRequestId: {
        type: String,
        unique: true,
        sparse: true,
      },

      deviceId: {
        type: String,
        trim: true,
        index: true,
      },

      deviceIdentityHash: {
        type: String,
        trim: true,
        minlength: 64,
        maxlength: 64,
        match: /^[a-f0-9]{64}$/i,
        index: true,
      },

      // Optional for backward compatibility. An explicitly null value means
      // the prior binding is retained for future comparison but was not
      // verified during the current refresh, so restricted offers fail closed.
      deviceIdentityVerifiedAt: {
        type: Date,
        default: undefined,
      },

      expiresAt: {
        type: Date,
        required: true,
        index: true,
      },

      revokedAt: {
        type: Date,
        default: null,
        index: true,
      },

      lastUsedAt: {
        type: Date,
        default: Date.now,
      },
    },
    {
      timestamps: true,
    },
  );

const CustomerSession: Model<ICustomerSession> =
  model<ICustomerSession>(
    "CustomerSession",
    customerSessionSchema,
  );

export default CustomerSession;
/** Ensure the OTP idempotency constraint exists even when Mongoose autoIndex is disabled. */
export const ensureOtpRequestSessionIndex = async (): Promise<void> => {
  await CustomerSession.collection.createIndex(
    { otpRequestId: 1 },
    {
      unique: true,
      sparse: true,
      name: "otpRequestId_1",
    },
  );
};
