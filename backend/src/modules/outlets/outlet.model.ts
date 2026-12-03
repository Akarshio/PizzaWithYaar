import mongoose, {
  Document,
  Schema,
} from "mongoose";

// ============================================================
// OUTLET LOCATION
// ============================================================

export interface IOutletLocation {
  address?: string;
  latitude?: number;
  longitude?: number;
}


// ============================================================
// DELIVERY SCHEDULE
// ============================================================

export type OutletDeliveryDay =
  | "monday"
  | "tuesday"
  | "wednesday"
  | "thursday"
  | "friday"
  | "saturday"
  | "sunday";

export interface IOutletDeliverySlot {
  startTime: string;
  endTime: string;
  deliveryRangeKm?: number;
}

export interface IOutletDeliverySchedule {
  monday: IOutletDeliverySlot[];
  tuesday: IOutletDeliverySlot[];
  wednesday: IOutletDeliverySlot[];
  thursday: IOutletDeliverySlot[];
  friday: IOutletDeliverySlot[];
  saturday: IOutletDeliverySlot[];
  sunday: IOutletDeliverySlot[];
}

// ============================================================
// OUTLET
// ============================================================

export interface IOutlet
  extends Document {
  code: string;
  name: string;
  active: boolean;
  isMain: boolean;
  deliveryEnabled: boolean;
  deliverySchedule: IOutletDeliverySchedule;

  /** Optional outlet-specific customer support contact details. */
  supportPhone?: string;
  whatsappNumber?: string;

  location?: IOutletLocation;

  createdAt: Date;
  updatedAt: Date;
}


// ============================================================
// LOCATION SCHEMA
// ============================================================

const outletLocationSchema =
  new Schema<IOutletLocation>(
    {
      address: {
        type: String,
        trim: true,
      },

      latitude: {
        type: Number,
        min: -90,
        max: 90,
      },

      longitude: {
        type: Number,
        min: -180,
        max: 180,
      },
    },
    {
      _id: false,
    }
  );


// ============================================================
// DELIVERY SCHEDULE SCHEMA
// ============================================================

const outletDeliverySlotSchema =
  new Schema<IOutletDeliverySlot>(
    {
      startTime: {
        type: String,
        required: true,
        match: /^(?:[01]\d|2[0-3]):[0-5]\d$/,
      },
      endTime: {
        type: String,
        required: true,
        match: /^(?:[01]\d|2[0-3]):[0-5]\d$/,
      },
      // Optional for legacy schedule entries. Missing values fall back
      // to the existing global 7 km delivery radius.
      deliveryRangeKm: {
        type: Number,
        min: 0,
      },
    },
    {
      _id: false,
    },
  );

const emptyDeliverySchedule: IOutletDeliverySchedule = {
  monday: [],
  tuesday: [],
  wednesday: [],
  thursday: [],
  friday: [],
  saturday: [],
  sunday: [],
};

const outletDeliveryScheduleSchema =
  new Schema<IOutletDeliverySchedule>(
    {
      monday: { type: [outletDeliverySlotSchema], default: [] },
      tuesday: { type: [outletDeliverySlotSchema], default: [] },
      wednesday: { type: [outletDeliverySlotSchema], default: [] },
      thursday: { type: [outletDeliverySlotSchema], default: [] },
      friday: { type: [outletDeliverySlotSchema], default: [] },
      saturday: { type: [outletDeliverySlotSchema], default: [] },
      sunday: { type: [outletDeliverySlotSchema], default: [] },
    },
    { _id: false },
  );

// ============================================================
// OUTLET SCHEMA
// ============================================================

const outletSchema =
  new Schema<IOutlet>(
    {
      code: {
        type: String,
        required: true,
        unique: true,
        index: true,
        uppercase: true,
        trim: true,
      },

      name: {
        type: String,
        required: true,
        trim: true,
      },

      active: {
        type: Boolean,
        default: true,
      },

      // Explicit business default/main outlet. Legacy outlets without the
      // field remain resolvable through the serviceability fallback rules.
      isMain: {
        type: Boolean,
        default: false,
        index: true,
      },

      // Separate delivery availability control.
      // Existing outlets without this field remain effectively enabled
      // until an owner explicitly changes the delivery status.
      deliveryEnabled: {
        type: Boolean,
        default: true,
      },

      deliverySchedule: {
        type: outletDeliveryScheduleSchema,
        default: emptyDeliverySchedule,
      },

      // Optional customer-facing support contacts; populated per outlet when available.
      supportPhone: {
        type: String,
        trim: true,
      },
      whatsappNumber: {
        type: String,
        trim: true,
      },

      location: {
        type: outletLocationSchema,
        default: undefined,
      },
    },
    {
      timestamps: true,
    }
  );


outletSchema.index(
  { isMain: 1 },
  { unique: true, partialFilterExpression: { isMain: true } },
);

export const Outlet =
  mongoose.model<IOutlet>(
    "Outlet",
    outletSchema
  );