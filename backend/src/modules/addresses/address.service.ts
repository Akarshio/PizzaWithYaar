import { Types } from "mongoose";

import CustomerAddress, {
  type AddressLabel,
  type ICustomerAddress,
} from "./address.model.js";

export interface CreateAddressInput {
  label: AddressLabel;
  receiverName: string;
  receiverPhone: string;
  addressLine1: string;
  addressLine2?: string;
  landmark?: string;
  city: string;
  state: string;
  pincode: string;
  latitude: number;
  longitude: number;
  isDefault?: boolean;
}

export type UpdateAddressInput =
  Partial<CreateAddressInput>;

const validateCoordinates = (
  latitude: number,
  longitude: number,
): void => {
  if (
    !Number.isFinite(latitude) ||
    latitude < -90 ||
    latitude > 90
  ) {
    throw new Error(
      "Invalid latitude",
    );
  }

  if (
    !Number.isFinite(longitude) ||
    longitude < -180 ||
    longitude > 180
  ) {
    throw new Error(
      "Invalid longitude",
    );
  }
};

const normalizeAddressInput = (
  input: CreateAddressInput,
): CreateAddressInput => {
  const receiverName =
    input.receiverName.trim();

  const receiverPhone =
    input.receiverPhone.replace(
      /\D/g,
      "",
    );

  const addressLine1 =
    input.addressLine1.trim();

  const addressLine2 =
    input.addressLine2?.trim();

  const landmark =
    input.landmark?.trim();

  const city =
    input.city.trim();

  const state =
    input.state.trim();

  const pincode =
    input.pincode.trim();

  if (
    receiverName.length < 2
  ) {
    throw new Error(
      "Receiver name must be at least 2 characters",
    );
  }

  if (
    receiverName.length > 80
  ) {
    throw new Error(
      "Receiver name is too long",
    );
  }

  if (
    receiverPhone.length !== 10
  ) {
    throw new Error(
      "Valid 10-digit receiver phone number is required",
    );
  }

  if (
    addressLine1.length < 3
  ) {
    throw new Error(
      "Address line 1 is required",
    );
  }

  if (
    city.length < 2
  ) {
    throw new Error(
      "City is required",
    );
  }

  if (
    state.length < 2
  ) {
    throw new Error(
      "State is required",
    );
  }

  if (
    !/^\d{6}$/.test(pincode)
  ) {
    throw new Error(
      "Valid 6-digit pincode is required",
    );
  }

  validateCoordinates(
    input.latitude,
    input.longitude,
  );

  return {
    ...input,
    receiverName,
    receiverPhone,
    addressLine1,
    addressLine2:
      addressLine2 || undefined,
    landmark:
      landmark || undefined,
    city,
    state,
    pincode,
  };
};

const ensureCustomerObjectId = (
  customerId: string,
): Types.ObjectId => {
  if (
    !Types.ObjectId.isValid(
      customerId,
    )
  ) {
    throw new Error(
      "Invalid customer ID",
    );
  }

  return new Types.ObjectId(
    customerId,
  );
};

const getAddressResponse = (
  address: ICustomerAddress,
) => ({
  id: address._id.toString(),
  label: address.label,
  receiverName:
    address.receiverName,
  receiverPhone:
    address.receiverPhone,
  addressLine1:
    address.addressLine1,
  addressLine2:
    address.addressLine2,
  landmark:
    address.landmark,
  city: address.city,
  state: address.state,
  pincode: address.pincode,
  latitude: address.latitude,
  longitude: address.longitude,
  isDefault:
    address.isDefault,
  createdAt:
    address.createdAt,
  updatedAt:
    address.updatedAt,
});

export const getCustomerAddresses =
  async (
    customerId: string,
  ) => {
    const customerObjectId =
      ensureCustomerObjectId(
        customerId,
      );

    const addresses =
      await CustomerAddress.find({
        customerId:
          customerObjectId,
      }).sort({
        isDefault: -1,
        createdAt: -1,
      });

    return addresses.map(
      getAddressResponse,
    );
  };

export const getCustomerAddressById =
  async (
    customerId: string,
    addressId: string,
  ) => {
    const customerObjectId =
      ensureCustomerObjectId(
        customerId,
      );

    if (
      !Types.ObjectId.isValid(
        addressId,
      )
    ) {
      throw new Error(
        "Invalid address ID",
      );
    }

    const address =
      await CustomerAddress.findOne({
        _id: addressId,
        customerId:
          customerObjectId,
      });

    if (!address) {
      throw new Error(
        "Address not found",
      );
    }

    return getAddressResponse(
      address,
    );
  };

export const createCustomerAddress =
  async (
    customerId: string,
    input: CreateAddressInput,
  ) => {
    const customerObjectId =
      ensureCustomerObjectId(
        customerId,
      );

    const normalized =
      normalizeAddressInput(
        input,
      );

    const existingCount =
      await CustomerAddress.countDocuments(
        {
          customerId:
            customerObjectId,
        },
      );

    const shouldBeDefault =
      normalized.isDefault === true ||
      existingCount === 0;

    /*
     * Only one default address.
     */
    if (shouldBeDefault) {
      await CustomerAddress.updateMany(
        {
          customerId:
            customerObjectId,
          isDefault: true,
        },
        {
          $set: {
            isDefault: false,
          },
        },
      );
    }

    const address =
      await CustomerAddress.create(
        {
          customerId:
            customerObjectId,

          label:
            normalized.label,

          receiverName:
            normalized.receiverName,

          receiverPhone:
            normalized.receiverPhone,

          addressLine1:
            normalized.addressLine1,

          addressLine2:
            normalized.addressLine2,

          landmark:
            normalized.landmark,

          city:
            normalized.city,

          state:
            normalized.state,

          pincode:
            normalized.pincode,

          latitude:
            normalized.latitude,

          longitude:
            normalized.longitude,

          isDefault:
            shouldBeDefault,
        },
      );

    return getAddressResponse(
      address,
    );
  };

export const updateCustomerAddress =
  async (
    customerId: string,
    addressId: string,
    input: UpdateAddressInput,
  ) => {
    const customerObjectId =
      ensureCustomerObjectId(
        customerId,
      );

    if (
      !Types.ObjectId.isValid(
        addressId,
      )
    ) {
      throw new Error(
        "Invalid address ID",
      );
    }

    const address =
      await CustomerAddress.findOne({
        _id: addressId,
        customerId:
          customerObjectId,
      });

    if (!address) {
      throw new Error(
        "Address not found",
      );
    }

    const updateData =
      { ...input };

    if (
      updateData.receiverName !==
      undefined
    ) {
      const name =
        updateData.receiverName.trim();

      if (
        name.length < 2 ||
        name.length > 80
      ) {
        throw new Error(
          "Receiver name must be between 2 and 80 characters",
        );
      }

      updateData.receiverName =
        name;
    }

    if (
      updateData.receiverPhone !==
      undefined
    ) {
      const phone =
        updateData.receiverPhone.replace(
          /\D/g,
          "",
        );

      if (
        phone.length !== 10
      ) {
        throw new Error(
          "Valid 10-digit receiver phone number is required",
        );
      }

      updateData.receiverPhone =
        phone;
    }

    if (
      updateData.addressLine1 !==
      undefined
    ) {
      const value =
        updateData.addressLine1.trim();

      if (value.length < 3) {
        throw new Error(
          "Address line 1 is required",
        );
      }

      updateData.addressLine1 =
        value;
    }

    if (
      updateData.addressLine2 !==
      undefined
    ) {
      updateData.addressLine2 =
        updateData.addressLine2
          .trim() || undefined;
    }

    if (
      updateData.landmark !==
      undefined
    ) {
      updateData.landmark =
        updateData.landmark
          .trim() || undefined;
    }

    if (
      updateData.city !==
      undefined
    ) {
      const value =
        updateData.city.trim();

      if (value.length < 2) {
        throw new Error(
          "City is required",
        );
      }

      updateData.city =
        value;
    }

    if (
      updateData.state !==
      undefined
    ) {
      const value =
        updateData.state.trim();

      if (value.length < 2) {
        throw new Error(
          "State is required",
        );
      }

      updateData.state =
        value;
    }

    if (
      updateData.pincode !==
      undefined
    ) {
      const value =
        updateData.pincode.trim();

      if (
        !/^\d{6}$/.test(value)
      ) {
        throw new Error(
          "Valid 6-digit pincode is required",
        );
      }

      updateData.pincode =
        value;
    }

    if (
      updateData.latitude !==
        undefined ||
      updateData.longitude !==
        undefined
    ) {
      const latitude =
        updateData.latitude ??
        address.latitude;

      const longitude =
        updateData.longitude ??
        address.longitude;

      validateCoordinates(
        latitude,
        longitude,
      );

      updateData.latitude =
        latitude;

      updateData.longitude =
        longitude;
    }

    if (
      updateData.label !==
        undefined &&
      ![
        "home",
        "work",
        "other",
      ].includes(
        updateData.label,
      )
    ) {
      throw new Error(
        "Invalid address label",
      );
    }

    if (
      updateData.isDefault === true
    ) {
      await CustomerAddress.updateMany(
        {
          customerId:
            customerObjectId,
          _id: {
            $ne: address._id,
          },
          isDefault: true,
        },
        {
          $set: {
            isDefault: false,
          },
        },
      );
    }

    Object.assign(
      address,
      updateData,
    );

    await address.save();

    return getAddressResponse(
      address,
    );
  };

export const deleteCustomerAddress =
  async (
    customerId: string,
    addressId: string,
  ) => {
    const customerObjectId =
      ensureCustomerObjectId(
        customerId,
      );

    if (
      !Types.ObjectId.isValid(
        addressId,
      )
    ) {
      throw new Error(
        "Invalid address ID",
      );
    }

    const address =
      await CustomerAddress.findOne({
        _id: addressId,
        customerId:
          customerObjectId,
      });

    if (!address) {
      throw new Error(
        "Address not found",
      );
    }

    const wasDefault =
      address.isDefault;

    await address.deleteOne();

    if (wasDefault) {
      const replacement =
        await CustomerAddress.findOne({
          customerId:
            customerObjectId,
        }).sort({
          createdAt: -1,
        });

      if (replacement) {
        replacement.isDefault =
          true;

        await replacement.save();
      }
    }

    return {
      deleted: true,
    };
  };

export const setDefaultCustomerAddress =
  async (
    customerId: string,
    addressId: string,
  ) => {
    const customerObjectId =
      ensureCustomerObjectId(
        customerId,
      );

    if (
      !Types.ObjectId.isValid(
        addressId,
      )
    ) {
      throw new Error(
        "Invalid address ID",
      );
    }

    const address =
      await CustomerAddress.findOne({
        _id: addressId,
        customerId:
          customerObjectId,
      });

    if (!address) {
      throw new Error(
        "Address not found",
      );
    }

    await CustomerAddress.updateMany(
      {
        customerId:
          customerObjectId,
        _id: {
          $ne: address._id,
        },
        isDefault: true,
      },
      {
        $set: {
          isDefault: false,
        },
      },
    );

    address.isDefault =
      true;

    await address.save();

    return getAddressResponse(
      address,
    );
  };