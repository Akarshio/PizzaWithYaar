import crypto from "node:crypto";
import axios from "axios";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import Customer from "./customer.model.js";
import CustomerSession from "./customerSession.model.js";
import { CustomerDevice } from "./customerDevice.model.js";
import CustomerAddress from "../addresses/address.model.js";
import {
  blockCustomerCodByPhone,
  getCustomerCodRestriction,
  getCustomerIdentityHash,
  normalizeCustomerPhone as normalizePhone,
  releaseCustomerCodByPhone,
  resolveCustomerCodEligibility,
} from "./customerCodRestriction.service.js";

const OTP_TTL_MS =
  Number(
    process.env.CUSTOMER_OTP_TTL_MINUTES ?? "5",
  ) *
  60 *
  1000;

const OTP_RESEND_COOLDOWN_MS =
  Number(
    process.env.CUSTOMER_OTP_RESEND_COOLDOWN_SECONDS ??
      "30",
  ) *
  1000;

const OTP_MAX_ATTEMPTS =
  Number(
    process.env.CUSTOMER_OTP_MAX_ATTEMPTS ?? "5",
  );

const REFRESH_TOKEN_TTL_DAYS =
  Number(
    process.env.CUSTOMER_REFRESH_TOKEN_TTL_DAYS ??
      "180",
  );

const hashValue = (
  value: string,
): string =>
  crypto
    .createHash("sha256")
    .update(value)
    .digest("hex");

const generateOtp = (): string =>
  crypto
    .randomInt(100000, 1000000)
    .toString();

/**
 * Optional Google Play reviewer access.
 *
 * Disabled unless PLAY_REVIEW_ACCESS_ENABLED=true. When enabled, only the
 * specifically configured reviewer phone receives the configured reviewer OTP
 * through the normal OTP verification flow. Each request re-issues the same
 * configured credential, while normal single-use/expiry verification remains
 * unchanged; no OTP is returned to the app.
 * Keep both values in secret-managed backend environment variables.
 */
const getPlayReviewOtp = (
  normalizedPhone: string,
): string | null => {
  if (
    process.env.PLAY_REVIEW_ACCESS_ENABLED?.trim() !==
    "true"
  ) {
    return null;
  }

  const configuredPhone =
    process.env.PLAY_REVIEW_PHONE?.trim();
  const configuredOtp =
    process.env.PLAY_REVIEW_OTP?.trim();

  if (!configuredPhone || !configuredOtp) {
    throw new Error(
      "Play reviewer access is enabled but PLAY_REVIEW_PHONE or PLAY_REVIEW_OTP is not configured.",
    );
  }

  let normalizedConfiguredPhone: string;

  try {
    normalizedConfiguredPhone =
      normalizePhone(configuredPhone);
  } catch {
    throw new Error(
      "PLAY_REVIEW_PHONE must be a valid 10-digit Indian mobile number.",
    );
  }

  if (normalizedConfiguredPhone !== normalizedPhone) {
    return null;
  }

  if (!/^\d{6}$/.test(configuredOtp)) {
    throw new Error(
      "PLAY_REVIEW_OTP must be exactly 6 digits.",
    );
  }

  return configuredOtp;
};

const generateRefreshToken =
  (): string =>
    crypto.randomBytes(48).toString("hex");

const getJwtSecret = (): string => {
  const secret =
    process.env.CUSTOMER_JWT_SECRET;

  if (!secret) {
    throw new Error(
      "CUSTOMER_JWT_SECRET is not configured",
    );
  }

  return secret;
};

const createAccessToken = (
  customerId: string,
): string =>
  jwt.sign(
    {
      sub: customerId,
      type: "customer",
    },
    getJwtSecret(),
    {
      expiresIn:
        (process.env.CUSTOMER_ACCESS_TOKEN_TTL ??
          "15m") as jwt.SignOptions["expiresIn"],
    },
  );

const getRefreshExpiry = (): Date => {
  const expiry = new Date();

  expiry.setDate(
    expiry.getDate() +
      REFRESH_TOKEN_TTL_DAYS,
  );

  return expiry;
};

const getCustomerResponse = (
  customer: InstanceType<typeof Customer>,
) => ({
  id: customer._id.toString(),
  phone: customer.phone,
  name: customer.name,
  active: customer.active,
  cashOnDeliveryEnabled:
    customer.cashOnDeliveryEnabled,
});

/*
 * ============================================================
 * ADMIN - UPDATE CUSTOMER COD ELIGIBILITY
 * ============================================================
 *
 * This only changes the existing
 * cashOnDeliveryEnabled field.
 *
 * true  -> COD allowed
 * false -> COD blocked
 * ============================================================
 */
export const setCustomerCodEligibility = async (
  customerId: string,
  enabled: boolean,
) => {
  const session =
    await mongoose.startSession();

  try {
    let updatedCustomer:
      | InstanceType<typeof Customer>
      | null = null;

    await session.withTransaction(
      async () => {
        const customer =
          await Customer.findById(
            customerId,
          ).session(session);

        if (!customer) {
          throw new Error(
            "Customer account not found",
          );
        }

        if (enabled) {
          await releaseCustomerCodByPhone(
            customer.phone,
            session,
          );
        } else {
          await blockCustomerCodByPhone(
            customer.phone,
            "ADMIN_COD_BLOCK",
            session,
          );
        }

        customer.cashOnDeliveryEnabled =
          enabled;

        await customer.save({
          session,
        });

        updatedCustomer =
          customer;
      },
    );

    if (!updatedCustomer) {
      throw new Error(
        "Customer COD update failed",
      );
    }

    return getCustomerResponse(
      updatedCustomer,
    );
  } finally {
    await session.endSession();
  }
};

export const getCustomerById = async (
  customerId: string,
) => {
  const customer =
    await Customer.findById(
      customerId,
    );

  if (!customer) {
    throw new Error(
      "Customer account not found",
    );
  }

  if (!customer.active) {
    throw new Error(
      "Customer account is inactive",
    );
  }

  const codEligibility =
    await resolveCustomerCodEligibility(
      customer.phone,
      customer.cashOnDeliveryEnabled,
    );

  if (
    customer.cashOnDeliveryEnabled !==
    codEligibility.enabled
  ) {
    customer.cashOnDeliveryEnabled =
      codEligibility.enabled;

    await customer.save();
  }

  return getCustomerResponse(
    customer,
  );
};

export const sendOtp = async (
  phone: string,
) => {
  const normalizedPhone =
    normalizePhone(phone);

  let customer =
    await Customer.findOne({
      phone: normalizedPhone,
    });

  if (!customer) {
    const restriction =
      await getCustomerCodRestriction(
        normalizedPhone,
      );

    customer = await Customer.create({
      phone: normalizedPhone,
      name: "",
      active: true,
      cashOnDeliveryEnabled:
        !restriction,
    });
  } else {
    const codEligibility =
      await resolveCustomerCodEligibility(
        customer.phone,
        customer.cashOnDeliveryEnabled,
      );

    if (
      customer.cashOnDeliveryEnabled !==
      codEligibility.enabled
    ) {
      customer.cashOnDeliveryEnabled =
        codEligibility.enabled;
      await customer.save();
    }
  }

  if (!customer.active) {
    throw new Error(
      "Customer account is inactive",
    );
  }

  const lastSentAt =
    customer.otpLastSentAt?.getTime();

  if (
    lastSentAt &&
    Date.now() - lastSentAt <
      OTP_RESEND_COOLDOWN_MS
  ) {
    const waitSeconds =
      Math.ceil(
        (OTP_RESEND_COOLDOWN_MS -
          (Date.now() -
            lastSentAt)) /
          1000,
      );

    throw new Error(
      `Please wait ${waitSeconds} seconds before requesting another OTP`,
    );
  }

  const playReviewOtp =
    getPlayReviewOtp(normalizedPhone);

  const otp =
    playReviewOtp ??
    generateOtp();

  customer.otpHash =
    hashValue(otp);

  customer.otpExpiresAt =
    new Date(
      Date.now() +
        OTP_TTL_MS,
    );

  customer.otpLastSentAt =
    new Date();

  customer.otpAttempts = 0;

  await customer.save();

  const apiKey =
    process.env.FAST2SMS_API_KEY?.trim();

  // Approved Smart OTP Template ID from Fast2SMS dashboard.
  // Can be overridden through Cloud Run environment variables.
  const otpId =
    process.env.FAST2SMS_OTP_ID?.trim() ||
    "6f4b694c97";

  if (playReviewOtp) {
    return {
      customerId:
        customer._id.toString(),

      expiresInSeconds:
        Math.floor(OTP_TTL_MS / 1000),

      resendAfterSeconds:
        Math.floor(
          OTP_RESEND_COOLDOWN_MS / 1000,
        ),
    };
  }

  if (!apiKey) {
    throw new Error(
      "Fast2SMS is not configured. Set FAST2SMS_API_KEY on the backend.",
    );
  }

  const previousOtpState = {
    otpHash: customer.otpHash,
    otpExpiresAt:
      customer.otpExpiresAt,
    otpLastSentAt:
      customer.otpLastSentAt,
    otpAttempts:
      customer.otpAttempts,
  };

  customer.otpHash =
    hashValue(otp);

  customer.otpExpiresAt =
    new Date(
      Date.now() + OTP_TTL_MS,
    );

  customer.otpLastSentAt =
    new Date();

  customer.otpAttempts = 0;

  await customer.save();

  try {
    await axios.post(
      "https://www.fast2sms.com/dev/otp/send",
      {
        mobile: normalizedPhone,
        otp_id: otpId,
        otp_expiry: Math.max(
          1,
          Math.floor(OTP_TTL_MS / 60000),
        ),
        otp_length: otp.length,
        otp,
      },
      {
        headers: {
          Authorization: apiKey,
          "Content-Type": "application/json",
        },
        timeout: 10000,
      },
    );
  } catch (error) {
    customer.otpHash =
      previousOtpState.otpHash;

    customer.otpExpiresAt =
      previousOtpState.otpExpiresAt;

    customer.otpLastSentAt =
      previousOtpState.otpLastSentAt;

    customer.otpAttempts =
      previousOtpState.otpAttempts;

    await customer.save().catch(
      () => undefined,
    );

    if (axios.isAxiosError(error)) {
      const providerMessage =
        typeof error.response?.data?.message ===
        "string"
          ? error.response.data.message
          : undefined;

      throw new Error(
        providerMessage
          ? `Failed to send OTP: ${providerMessage}`
          : "Failed to send OTP. Please try again later.",
      );
    }

    throw new Error(
      "Failed to send OTP. Please try again later.",
    );
  }

  return {
    customerId:
      customer._id.toString(),

    expiresInSeconds:
      Math.floor(
        OTP_TTL_MS / 1000,
      ),

    resendAfterSeconds:
      Math.floor(
        OTP_RESEND_COOLDOWN_MS /
          1000,
      ),
  };
};

export const verifyOtp = async (
  phone: string,
  otp: string,
  deviceId?: string,
) => {
  const normalizedPhone =
    normalizePhone(phone);

  const customer =
    await Customer.findOne({
      phone: normalizedPhone,
    }).select(
      "+otpHash +otpExpiresAt +otpLastSentAt +otpAttempts",
    );

  if (!customer) {
    throw new Error(
      "Customer account not found",
    );
  }

  if (!customer.active) {
    throw new Error(
      "Customer account is inactive",
    );
  }

  if (
    !customer.otpHash ||
    !customer.otpExpiresAt
  ) {
    throw new Error(
      "OTP not requested",
    );
  }

  if (
    customer.otpExpiresAt.getTime() <=
    Date.now()
  ) {
    throw new Error(
      "OTP expired. Please request a new OTP",
    );
  }

  const currentAttempts =
    customer.otpAttempts ?? 0;

  if (
    currentAttempts >=
    OTP_MAX_ATTEMPTS
  ) {
    throw new Error(
      "Too many invalid OTP attempts. Please request a new OTP",
    );
  }

  if (
    hashValue(otp.trim()) !==
    customer.otpHash
  ) {
    customer.otpAttempts =
      currentAttempts + 1;

    await customer.save();

    const remaining =
      Math.max(
        0,
        OTP_MAX_ATTEMPTS -
          customer.otpAttempts,
      );

    throw new Error(
      `Invalid OTP. ${remaining} attempt(s) remaining`,
    );
  }

  /*
   * OTP is single-use.
   */
  customer.otpHash =
    undefined;

  customer.otpExpiresAt =
    undefined;

  customer.otpLastSentAt =
    undefined;

  customer.otpAttempts =
    0;

  await customer.save();

  /*
   * Revoke previously active customer
   * sessions before creating a fresh session.
   */
  await CustomerSession.updateMany(
    {
      customerId:
        customer._id,
      revokedAt: null,
    },
    {
      $set: {
        revokedAt:
          new Date(),
      },
    },
  );

  const refreshToken =
    generateRefreshToken();

  await CustomerSession.create({
    customerId:
      customer._id,

    refreshTokenHash:
      hashValue(refreshToken),

    deviceId:
      deviceId?.trim() ||
      undefined,

    expiresAt:
      getRefreshExpiry(),

    revokedAt:
      null,

    lastUsedAt:
      new Date(),
  });

  return {
    accessToken:
      createAccessToken(
        customer._id.toString(),
      ),

    refreshToken,

    customer:
      getCustomerResponse(
        customer,
      ),
  };
};

export const refreshSession =
  async (
    refreshToken: string,
  ) => {
    if (
      !refreshToken ||
      !refreshToken.trim()
    ) {
      throw new Error(
        "Refresh token is required",
      );
    }

    const oldHash =
      hashValue(
        refreshToken.trim(),
      );

    const session =
      await CustomerSession.findOne(
        {
          refreshTokenHash:
            oldHash,

          revokedAt: null,

          expiresAt: {
            $gt: new Date(),
          },
        },
      );

    if (!session) {
      throw new Error(
        "Refresh session expired or revoked",
      );
    }

    const customer =
      await Customer.findById(
        session.customerId,
      );

    if (
      !customer ||
      !customer.active
    ) {
      throw new Error(
        "Customer account is unavailable",
      );
    }

    /*
     * Refresh-token rotation:
     * old token becomes unusable.
     */
    session.revokedAt =
      new Date();

    await session.save();

    const newRefreshToken =
      generateRefreshToken();

    await CustomerSession.create({
      customerId:
        customer._id,

      refreshTokenHash:
        hashValue(
          newRefreshToken,
        ),

      deviceId:
        session.deviceId,

      expiresAt:
        getRefreshExpiry(),

      revokedAt:
        null,

      lastUsedAt:
        new Date(),
    });

    return {
      accessToken:
        createAccessToken(
          customer._id.toString(),
        ),

      refreshToken:
        newRefreshToken,

      customer:
        getCustomerResponse(
          customer,
        ),
    };
  };

export const logout = async (
  refreshToken: string,
) => {
  if (
    !refreshToken ||
    !refreshToken.trim()
  ) {
    return;
  }

  await CustomerSession.updateOne(
    {
      refreshTokenHash:
        hashValue(
          refreshToken.trim(),
        ),

      revokedAt: null,
    },
    {
      $set: {
        revokedAt:
          new Date(),
      },
    },
  );
};

export const setCustomerCodEligibilityByPhone =
  async (
    phone: string,
    enabled: boolean,
  ) => {
    const normalizedPhone =
      normalizePhone(phone);

    const session =
      await mongoose.startSession();

    try {
      let customer:
        | InstanceType<typeof Customer>
        | null = null;

      await session.withTransaction(
        async () => {
          if (enabled) {
            await releaseCustomerCodByPhone(
              normalizedPhone,
              session,
            );
          } else {
            await blockCustomerCodByPhone(
              normalizedPhone,
              "ADMIN_COD_BLOCK",
              session,
            );
          }

          customer =
            await Customer.findOne({
              phone: normalizedPhone,
            }).session(session);

          if (customer) {
            customer.cashOnDeliveryEnabled =
              enabled;

            await customer.save({
              session,
            });
          }
        },
      );

      return {
        identityHash:
          getCustomerIdentityHash(
            normalizedPhone,
          ),
        customer: customer
          ? getCustomerResponse(
              customer,
            )
          : null,
        cashOnDeliveryEnabled:
          enabled,
      };
    } finally {
      await session.endSession();
    }
  };

export const deleteCustomerAccount = async (
  customerId: string,
) => {
  if (
    !customerId ||
    !customerId.trim()
  ) {
    throw new Error(
      "Customer is required",
    );
  }

  if (!mongoose.isValidObjectId(customerId)) {
    throw new Error(
      "Invalid customer ID",
    );
  }

  const session =
    await mongoose.startSession();

  try {
    let codRestrictionRetained =
      false;

    await session.withTransaction(
      async () => {
        const customer =
          await Customer.findById(
            customerId,
          ).session(session);

        if (!customer) {
          throw new Error(
            "Customer account not found",
          );
        }

        if (!customer.active) {
          throw new Error(
            "Customer account is inactive",
          );
        }

        /*
         * Preserve an existing active identity-level COD
         * restriction. For legacy blocked customers that
         * only have cashOnDeliveryEnabled=false, create the
         * minimum identity-level restriction before deleting
         * the account so account recreation cannot bypass it.
         */
        let restriction =
          await getCustomerCodRestriction(
            customer.phone,
            session,
          );

        if (
          !restriction &&
          !customer.cashOnDeliveryEnabled
        ) {
          restriction =
            await blockCustomerCodByPhone(
              customer.phone,
              "LEGACY_COD_BLOCK",
              session,
            );
        }

        codRestrictionRetained =
          Boolean(restriction);

        /*
         * Delete account-scoped authentication and
         * notification records immediately.
         */
        await CustomerSession.deleteMany({
          customerId: customer._id,
        }).session(session);

        await CustomerDevice.deleteMany({
          customerId: customer._id,
        }).session(session);

        /*
         * Saved addresses are direct account data and are
         * removed with the deleted account.
         */
        await CustomerAddress.deleteMany({
          customerId: customer._id,
        }).session(session);

        /*
         * Historical order/payment records are intentionally
         * not deleted here. They can be required for order,
         * payment, accounting, audit, dispute, and security
         * purposes and are covered by the application's
         * documented retention policy.
         */
        await Customer.deleteOne({
          _id: customer._id,
        }).session(session);
      },
    );

    return {
      deleted: true,
      codRestrictionRetained,
    };
  } finally {
    await session.endSession();
  }
};

export const updateCustomerProfile = async (
  customerId: string,
  name: string,
) => {
  const trimmedName = name.trim();

  if (trimmedName.length < 2) {
    throw new Error(
      "Name must be at least 2 characters",
    );
  }

  if (trimmedName.length > 80) {
    throw new Error(
      "Name must be 80 characters or less",
    );
  }

  const customer =
    await Customer.findByIdAndUpdate(
      customerId,
      {
        $set: {
          name: trimmedName,
        },
      },
      {
        new: true,
        runValidators: true,
      },
    );

  if (!customer) {
    throw new Error(
      "Customer account not found",
    );
  }

  if (!customer.active) {
    throw new Error(
      "Customer account is inactive",
    );
  }

  return getCustomerResponse(
    customer,
  );
};