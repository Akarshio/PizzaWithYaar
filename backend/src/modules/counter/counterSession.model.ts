import mongoose, {
  Document,
  Schema,
} from "mongoose";

export interface ICounterSession
  extends Document {
  sessionId: string;
  counterUserId: mongoose.Types.ObjectId;
  outletId: mongoose.Types.ObjectId;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const counterSessionSchema =
  new Schema<ICounterSession>(
    {
      sessionId: {
        type: String,
        required: true,
        unique: true,
        index: true,
      },

      counterUserId: {
        type: Schema.Types.ObjectId,
        ref: "CounterUser",
        required: true,
        index: true,
      },

      outletId: {
        type: Schema.Types.ObjectId,
        ref: "Outlet",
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

counterSessionSchema.index(
  { expiresAt: 1 },
  { expireAfterSeconds: 0 }
);

export const CounterSession =
  mongoose.model<ICounterSession>(
    "CounterSession",
    counterSessionSchema
  );
