import crypto from "node:crypto";
import axios from "axios";
import jwt from "jsonwebtoken";
import mongoose from "mongoose";

import Customer from "./customer.model.js";
import CustomerSession from "./customerSession.model.js";
import { CustomerDevice } from "./customerDevice.model.js";
import CustomerAddress from "../addresses/address.model.js";
import {
  compareCustomerSessionDeviceIdentity,
  hashPhoneNumberOfferAndroidId,
} from "./phoneNumberOfferDeviceIdentity.js";
import {
  blockCustomerCodByPhone,
  getCustomerCodRestriction,
  getCustomerIdentityHash,
  normalizeCustomerPhone as normalizePhone,
  releaseCustomerCodByPhone,
  resolveCustomerCodEligibility,
} from "./customerCodRestriction.service.js";
import {
  claimCustomerOtp,
  finalizeCustomerOtpClaim,
  getCustomerOtpClaimLeaseMs,
  inspectCustomerOtp,
  markCustomerOtpDelivery,
  releaseCustomerOtpClaim,
  reserveCustomerOtpSend,
  renewCustomerOtpClaim,
  rollbackCustomerOtpSend,
} from "./customerOtp.redis.js";
import {
  deriveCustomerOtpRefreshToken,
  generateCustomerOtp,
  hashCustomerOtp,
  isDefiniteFast2SmsRejection,
} from "./customerOtp.utils.js";
import { RedisOtpUnavailableError } from "../../lib/redisClient.js";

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

export class CustomerOtpSendError extends Error {
  constructor(
    message: string,
    readonly statusCode: number,
    readonly retryAfterSeconds?: number,
    readonly code = "OTP_DELIVERY_UNAVAILABLE",
  ) {
    super(message);
    this.name = "CustomerOtpSendError";
  }
}

export class CustomerDeviceIdentityBindingError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "CustomerDeviceIdentityBindingError";
  }
}

export class CustomerSessionRefreshError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly statusCode: number,
  ) {
    super(message);
    this.name = "CustomerSessionRefreshError";
  }
}

const buildOtpSendResponse = (
  customer: InstanceType<typeof Customer>,
  deliveryStatus: "delivered" | "delivery_unknown",
  deliveryMessage?: string,
) => ({
  customerId: customer._id.toString(),
  expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
  resendAfterSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
  deliveryStatus,
  ...(deliveryMessage ? { deliveryMessage } : {}),
});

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

const isConfirmedPreSessionWriteFailure = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false;
  const details = error as { name?: unknown; code?: unknown };
  // These errors are rejected before a MongoDB session document is written.
  return (
    details.name === "ValidationError" ||
    details.name === "CastError" ||
    details.code === 121
  );
};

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

// OTP session creation is retriable after a process crash. Deriving the
// refresh token from the immutable OTP request id makes the Mongo upsert
// idempotent without storing or logging plaintext credentials in Redis.
const generateOtpRefreshToken = (
  otpRequestId: string,
  customerId: string,
): string =>
  deriveCustomerOtpRefreshToken(
    getJwtSecret(),
    otpRequestId,
    customerId,
  );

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
  sessionId?: string,
): string =>
  jwt.sign(
    {
      sub: customerId,
      type: "customer",
      ...(sessionId ? { sid: sessionId } : {}),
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

export class CustomerOtpVerificationError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly statusCode = 401,
  ) {
    super(message);
    this.name = "CustomerOtpVerificationError";
  }
}

export const sendOtp = async (
  phone: string,
) => {
  const normalizedPhone =
    normalizePhone(phone);

  const playReviewOtp =
    getPlayReviewOtp(normalizedPhone);
  const apiKey =
    process.env.FAST2SMS_API_KEY?.trim();

  // Fail before creating a Customer or reserving Redis state when SMS cannot
  // be sent. Reviewer access follows its existing environment-gated path.
  if (!playReviewOtp && !apiKey) {
    throw new CustomerOtpSendError(
      "SMS delivery is temporarily unavailable. Please try again later.",
      503,
      undefined,
      "OTP_DELIVERY_UNAVAILABLE",
    );
  }

  // Customer creation/reuse, account activity and COD eligibility remain in
  // MongoDB exactly as before. Redis stores OTP state only.
  let customer = await Customer.findOne({
    phone: normalizedPhone,
  });

  if (!customer) {
    const restriction = await getCustomerCodRestriction(
      normalizedPhone,
    );

    try {
      customer = await Customer.create({
        phone: normalizedPhone,
        name: "",
        active: true,
        cashOnDeliveryEnabled: !restriction,
      });
    } catch (error) {
      const isDuplicatePhone =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: unknown }).code === 11000;

      if (!isDuplicatePhone) {
        throw error;
      }

      customer = await Customer.findOne({
        phone: normalizedPhone,
      });

      if (!customer) {
        throw new Error("Unable to prepare OTP request");
      }
    }
  } else {
    const codEligibility = await resolveCustomerCodEligibility(
      customer.phone,
      customer.cashOnDeliveryEnabled,
    );

    if (customer.cashOnDeliveryEnabled !== codEligibility.enabled) {
      customer.cashOnDeliveryEnabled = codEligibility.enabled;
      await customer.save();
    }
  }

  if (!customer.active) {
    throw new Error("Customer account is inactive");
  }

  const otp = playReviewOtp ?? generateCustomerOtp();
  const otpHash = hashCustomerOtp(otp);
  const requestId = crypto.randomUUID();
  const lastSentAt = Date.now();
  const expiresAt = lastSentAt + OTP_TTL_MS;

  let reservation;
  try {
    reservation = await reserveCustomerOtpSend({
      normalizedPhone,
      otpHash,
      expiresAt,
      requestId,
      cooldownMs: OTP_RESEND_COOLDOWN_MS,
    });
  } catch (error) {
    if (error instanceof RedisOtpUnavailableError) {
      throw new CustomerOtpSendError(
        "OTP service is temporarily unavailable. Please try again shortly.",
        503,
        undefined,
        "OTP_REDIS_UNAVAILABLE",
      );
    }
    throw error;
  }

  if (reservation.status === "verification_in_progress") {
    throw new CustomerOtpSendError(
      "OTP verification is already being processed. Please wait before requesting another OTP.",
      409,
      undefined,
      "OTP_VERIFICATION_IN_PROGRESS",
    );
  }

  if (reservation.status === "cooldown") {
    throw new CustomerOtpSendError(
      `Please wait ${reservation.retryAfterSeconds} seconds before requesting another OTP`,
      429,
      reservation.retryAfterSeconds,
      "OTP_RESEND_COOLDOWN",
    );
  }

  // The Play reviewer credential is reserved and activated in Redis, but is
  // deliberately not sent through Fast2SMS, matching the existing behaviour.
  if (playReviewOtp) {
    let deliveryState: Awaited<ReturnType<typeof markCustomerOtpDelivery>>;
    try {
      deliveryState = await markCustomerOtpDelivery(
        normalizedPhone,
        requestId,
        "delivered",
      );
    } catch {
      throw new CustomerOtpSendError(
        "OTP service is temporarily unavailable. Please try again shortly.",
        503,
        undefined,
        "OTP_REDIS_UNAVAILABLE",
      );
    }
    if (deliveryState === "superseded") {
      throw new CustomerOtpSendError(
        "This OTP request was superseded. Please request a new OTP.",
        503,
        undefined,
        "OTP_DELIVERY_UNAVAILABLE",
      );
    }

    return {
      customerId: customer._id.toString(),
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      resendAfterSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
    };
  }

  const otpId =
    process.env.FAST2SMS_OTP_ID?.trim() ||
    "6f4b694c97";

  try {
    const response = await axios.post(
      "https://www.fast2sms.com/dev/otp/send",
      {
        mobile: normalizedPhone,
        otp_id: otpId,
        otp_expiry: Math.max(
          1,
          Math.floor(OTP_TTL_MS / 60000),
        ),
        otp_length: 6,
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

    // Preserve Fast2SMS' existing response contract. A provider-side explicit
    // rejection is definitive; a timeout/network/5xx result is ambiguous.
    if (response.data?.return === false) {
      const providerError = new Error("Fast2SMS rejected the OTP request");
      Object.assign(providerError, { providerRejected: true });
      throw providerError;
    }
  } catch (error) {
    if (isDefiniteFast2SmsRejection(error)) {
      try {
        await rollbackCustomerOtpSend(
          normalizedPhone,
          requestId,
        );
      } catch {
        throw new CustomerOtpSendError(
          "OTP service is temporarily unavailable. Please try again shortly.",
          503,
          undefined,
          "OTP_REDIS_UNAVAILABLE",
        );
      }

      throw new CustomerOtpSendError(
        "Failed to send OTP. Please try again later.",
        502,
        undefined,
        "OTP_DELIVERY_UNAVAILABLE",
      );
    }

    // A timeout or lost/5xx response does not prove that Fast2SMS rejected the
    // message. Keep the new hash and cooldown, return a successful send flow,
    // and let the customer enter the OTP if the provider delivered it.
    let deliveryState: Awaited<ReturnType<typeof markCustomerOtpDelivery>> | null = null;
    try {
      deliveryState = await markCustomerOtpDelivery(
        normalizedPhone,
        requestId,
        "delivery_unknown",
      );
    } catch {
      // The reservation was persisted before contacting Fast2SMS and remains
      // verifiable while status is `sending`. Never roll it back here.
    }

    const message = deliveryState === "superseded"
      ? "We could not confirm delivery for this request. A newer OTP may have replaced it; use the most recently received code."
      : "Delivery could not be confirmed. Enter the OTP if you received it; otherwise request a resend when the resend timer allows.";

    return buildOtpSendResponse(customer, "delivery_unknown", message);
  }

  let deliveryState: Awaited<ReturnType<typeof markCustomerOtpDelivery>>;
  try {
    deliveryState = await markCustomerOtpDelivery(
      normalizedPhone,
      requestId,
      "delivered",
    );
  } catch {
    // Fast2SMS has acknowledged the SMS. The original Redis reservation/hash
    // is still present and verification accepts it while status is `sending`.
    return buildOtpSendResponse(
      customer,
      "delivery_unknown",
      "Fast2SMS accepted the request, but delivery status could not be confirmed. Enter the OTP if received; otherwise request a resend when permitted.",
    );
  }
  if (deliveryState === "superseded") {
    return buildOtpSendResponse(
      customer,
      "delivery_unknown",
      "A newer OTP request replaced this request. Use the most recently received OTP.",
    );
  }

  return buildOtpSendResponse(customer, "delivered");
};

export const verifyOtp = async (
  phone: string,
  otp: string,
  androidId?: string,
) => {
  const normalizedPhone = normalizePhone(phone);

  if (!/^\d{6}$/.test(otp.trim())) {
    throw new CustomerOtpVerificationError(
      "OTP must be exactly 6 digits.",
      "OTP_INVALID_FORMAT",
      400,
    );
  }

  const customer = await Customer.findOne({
    phone: normalizedPhone,
  });

  if (!customer) {
    // Even when the Customer document no longer exists, OTP-specific missing
    // and expiry responses are derived from Redis, never legacy Mongo fields.
    let otpState: Awaited<ReturnType<typeof inspectCustomerOtp>>;
    try {
      otpState = await inspectCustomerOtp(normalizedPhone);
    } catch (error) {
      if (error instanceof RedisOtpUnavailableError) {
        throw new CustomerOtpVerificationError(
          "OTP service is temporarily unavailable. Please try again shortly.",
          "OTP_REDIS_UNAVAILABLE",
          503,
        );
      }
      throw error;
    }

    if (otpState === "missing") {
      throw new CustomerOtpVerificationError(
        "OTP not requested",
        "OTP_NOT_REQUESTED",
      );
    }
    if (otpState === "expired") {
      throw new CustomerOtpVerificationError(
        "OTP expired. Please request a new OTP.",
        "OTP_EXPIRED",
      );
    }

    throw new Error("Customer account not found");
  }

  if (!customer.active) {
    throw new Error("Customer account is inactive");
  }

  let deviceIdentityHash: string | null = null;
  try {
    deviceIdentityHash = hashPhoneNumberOfferAndroidId(androidId);
  } catch {
    throw new CustomerOtpVerificationError(
      "Android device identity is invalid. Please update the app and try again.",
      "ANDROID_DEVICE_ID_INVALID",
      400,
    );
  }

  const claimId = crypto.randomUUID();
  let claim: Awaited<ReturnType<typeof claimCustomerOtp>>;

  try {
    claim = await claimCustomerOtp({
      normalizedPhone,
      otpHash: hashCustomerOtp(otp.trim()),
      claimId,
      maxAttempts: OTP_MAX_ATTEMPTS,
    });
  } catch (error) {
    if (error instanceof RedisOtpUnavailableError) {
      throw new CustomerOtpVerificationError(
        "OTP service is temporarily unavailable. Please try again shortly.",
        "OTP_REDIS_UNAVAILABLE",
        503,
      );
    }
    throw error;
  }

  switch (claim.status) {
    case "missing":
      throw new CustomerOtpVerificationError(
        "OTP not requested",
        "OTP_NOT_REQUESTED",
      );
    case "expired":
      throw new CustomerOtpVerificationError(
        "OTP expired. Please request a new OTP.",
        "OTP_EXPIRED",
      );
    case "invalid":
      throw new CustomerOtpVerificationError(
        `Invalid OTP. ${claim.remainingAttempts} attempt(s) remaining`,
        "OTP_INVALID",
      );
    case "max_attempts":
      throw new CustomerOtpVerificationError(
        "Too many invalid OTP attempts. Please request a new OTP",
        "OTP_MAX_ATTEMPTS_EXCEEDED",
      );
    case "already_claimed":
      throw new CustomerOtpVerificationError(
        "OTP verification is already being processed. Please request a new OTP if you do not get signed in.",
        "OTP_VERIFICATION_IN_PROGRESS",
      );
    case "consumed":
      throw new CustomerOtpVerificationError(
        "This OTP has already been used. Please request a new OTP.",
        "OTP_ALREADY_CONSUMED",
      );
    case "claimed":
      break;
  }

  const claimLeaseMs = getCustomerOtpClaimLeaseMs();
  // Fence session revocation to sessions that existed when this verifier
  // obtained its claim. A paused/stale worker must never revoke a session
  // created by a later verification after its lease has been recovered.
  const sessionRevocationCutoff = new Date();
  let sessionWriteStarted = false;
  let claimHeartbeatBusy = false;
  const heartbeat = setInterval(() => {
    if (claimHeartbeatBusy) return;
    claimHeartbeatBusy = true;
    void renewCustomerOtpClaim(
      normalizedPhone,
      claim.requestId,
      claimId,
      claimLeaseMs,
    )
      .catch(() => undefined)
      .finally(() => {
        claimHeartbeatBusy = false;
      });
  }, Math.max(1_000, Math.floor(claimLeaseMs / 3)));

  const assertClaimOwnership = async (): Promise<void> => {
    // A direct renewal proves this claim is still live and has not been
    // atomically recovered by another verifier.
    const renewed = await renewCustomerOtpClaim(
      normalizedPhone,
      claim.requestId,
      claimId,
      claimLeaseMs,
    );
    if (!renewed) {
      throw new CustomerOtpVerificationError(
        "OTP verification is being recovered by another request. Please try again shortly.",
        "OTP_VERIFICATION_IN_PROGRESS",
        409,
      );
    }
  };

  try {
    /*
     * Renew before touching sessions. The update excludes this OTP request's
     * session so a recovered verifier cannot revoke an already-created,
     * idempotent session from a previous interrupted attempt.
     */
    await assertClaimOwnership();
    await CustomerSession.updateMany(
      {
        customerId: customer._id,
        revokedAt: null,
        otpRequestId: { $ne: claim.requestId },
        createdAt: { $lte: sessionRevocationCutoff },
      },
      {
        $set: {
          revokedAt: new Date(),
        },
      },
    );

    await assertClaimOwnership();
    const refreshToken = generateOtpRefreshToken(
      claim.requestId,
      customer._id.toString(),
    );
    const sessionFields = {
      customerId: customer._id,
      refreshTokenHash: hashValue(refreshToken),
      ...(deviceIdentityHash
        ? { deviceIdentityHash, deviceIdentityVerifiedAt: new Date() }
        : {}),
      expiresAt: getRefreshExpiry(),
      revokedAt: null,
      lastUsedAt: new Date(),
      otpRequestId: claim.requestId,
    };

    // Unique sparse otpRequestId plus a deterministic refresh token makes
    // retries after an uncertain Mongo write find the same session.
    sessionWriteStarted = true;
    let otpSession: InstanceType<typeof CustomerSession> | null = null;
    try {
      otpSession = await CustomerSession.findOneAndUpdate(
        { otpRequestId: claim.requestId },
        { $setOnInsert: sessionFields },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
    } catch (error) {
      const duplicateKey =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: unknown }).code === 11000;
      if (!duplicateKey) throw error;
      otpSession = await CustomerSession.findOne({
        otpRequestId: claim.requestId,
      });
      if (!otpSession) throw error;
    }

    if (
      !otpSession ||
      String(otpSession.customerId) !== customer._id.toString() ||
      otpSession.refreshTokenHash !== hashValue(refreshToken)
    ) {
      throw new Error("Unable to recover the OTP authentication session");
    }

    // Revalidate ownership immediately before finalization. A delayed worker
    // cannot return tokens after its lease has expired or another verifier has
    // atomically recovered the claim.
    await assertClaimOwnership();

    // Create the access credential before consuming the OTP. If JWT signing
    // fails, the claim remains recoverable rather than consuming the code.
    const accessToken = createAccessToken(
      customer._id.toString(),
      otpSession._id.toString(),
    );
    let finalized = false;
    try {
      finalized = await finalizeCustomerOtpClaim(
        normalizedPhone,
        claim.requestId,
        claimId,
      );
    } catch (error) {
      if (!(error instanceof RedisOtpUnavailableError)) throw error;
      // Finalization is idempotent for the exact same claimId. If Redis ran
      // the script but its response was lost, a retry observes the consumed
      // marker; if it did not run, the same live claim can still finalize.
      finalized = await finalizeCustomerOtpClaim(
        normalizedPhone,
        claim.requestId,
        claimId,
      );
    }

    if (!finalized) {
      throw new CustomerOtpVerificationError(
        "OTP verification is being recovered. Please retry verification shortly.",
        "OTP_VERIFICATION_IN_PROGRESS",
        503,
      );
    }

    return {
      accessToken,
      refreshToken,
      customer: getCustomerResponse(customer),
      deviceIdentityVerified: Boolean(deviceIdentityHash),
    };
  } catch (error) {
    // Failures before the Mongo session upsert are confirmed pre-session
    // failures: release only this exact claim. Once an upsert was attempted,
    // its commit may be ambiguous; let the bounded lease recover it.
    if (!sessionWriteStarted || isConfirmedPreSessionWriteFailure(error)) {
      try {
        await releaseCustomerOtpClaim(
          normalizedPhone,
          claim.requestId,
          claimId,
        );
      } catch {
        // The lease provides bounded recovery if Redis cannot be reached.
      }
    }

    if (error instanceof RedisOtpUnavailableError) {
      throw new CustomerOtpVerificationError(
        "OTP service is temporarily unavailable. Please try again shortly.",
        "OTP_REDIS_UNAVAILABLE",
        503,
      );
    }

    throw error;
  } finally {
    clearInterval(heartbeat);
  }
};

/**
 * Bind an Android ANDROID_ID to an already-authenticated session without
 * requiring the customer to log out or repeat OTP. The refresh token is the
 * session proof: it resolves exactly one active CustomerSession owned by the
 * existing authenticated credential. The returned access token is upgraded
 * with that server-resolved session id so offer checks can read the hash.
 */
export const registerCustomerDeviceIdentityForSession = async (
  refreshToken: string,
  androidId: string | null | undefined,
  authenticatedCustomerId: string,
  authenticatedSessionId?: string,
) => {
  const normalizedRefreshToken = String(refreshToken ?? "").trim();
  if (!normalizedRefreshToken) {
    throw new CustomerDeviceIdentityBindingError(
      "A valid customer refresh session is required.",
      "CUSTOMER_DEVICE_SESSION_INVALID",
      401,
    );
  }

  let deviceIdentityHash: string | null = null;
  if (typeof androidId === "string" && androidId.trim()) {
    try {
      deviceIdentityHash = hashPhoneNumberOfferAndroidId(androidId);
    } catch {
      throw new CustomerDeviceIdentityBindingError(
        "Android device identity is invalid.",
        "ANDROID_DEVICE_ID_INVALID",
        400,
      );
    }
  }

  const now = new Date();
  const session = await CustomerSession.findOne({
    refreshTokenHash: hashValue(normalizedRefreshToken),
    customerId: authenticatedCustomerId,
    ...(authenticatedSessionId ? { _id: authenticatedSessionId } : {}),
    revokedAt: null,
    expiresAt: { $gt: now },
  });
  if (!session) {
    throw new CustomerDeviceIdentityBindingError(
      "Customer session expired or does not match the authenticated session.",
      "CUSTOMER_DEVICE_SESSION_INVALID",
      401,
    );
  }

  const customer = await Customer.findById(session.customerId);
  if (!customer || !customer.active) {
    throw new CustomerDeviceIdentityBindingError(
      "Customer account is unavailable.",
      "CUSTOMER_ACCOUNT_UNAVAILABLE",
      401,
    );
  }

  const existingHash = session.deviceIdentityHash ?? null;

  if (!deviceIdentityHash) {
    // Missing native identity or unavailable HMAC configuration is not an
    // authentication failure. Retain any existing hash for later comparison,
    // but mark it unverified so restricted Phone Number Offers fail closed.
    const markedUnverified = await CustomerSession.updateOne(
      {
        _id: session._id,
        customerId: session.customerId,
        refreshTokenHash: hashValue(normalizedRefreshToken),
        revokedAt: null,
        expiresAt: { $gt: now },
      },
      { $set: { deviceIdentityVerifiedAt: null, lastUsedAt: now } },
    );
    if (markedUnverified.matchedCount === 0) {
      throw new CustomerDeviceIdentityBindingError(
        "Customer session changed while device identity was being checked. Please retry.",
        "CUSTOMER_DEVICE_SESSION_CHANGED",
        409,
      );
    }
  } else {
    if (existingHash && existingHash !== deviceIdentityHash) {
      throw new CustomerDeviceIdentityBindingError(
        "This session is already bound to another Android device. Verify your phone number again on this device.",
        "CUSTOMER_DEVICE_IDENTITY_ALREADY_BOUND",
        409,
      );
    }

    // Compare-and-set: an unbound session can be bound once only. A concurrent
    // request for the same identity is idempotent; a different identity cannot
    // overwrite the winner's binding.
    const updated = await CustomerSession.findOneAndUpdate(
      {
        _id: session._id,
        customerId: session.customerId,
        refreshTokenHash: hashValue(normalizedRefreshToken),
        revokedAt: null,
        expiresAt: { $gt: new Date() },
        $or: [
          { deviceIdentityHash: { $exists: false } },
          { deviceIdentityHash: null },
          { deviceIdentityHash },
        ],
      },
      {
        $set: {
          deviceIdentityHash,
          deviceIdentityVerifiedAt: now,
          lastUsedAt: now,
        },
      },
      { new: true, runValidators: true },
    );

    if (!updated) {
      const latest = await CustomerSession.findById(session._id)
        .select("deviceIdentityHash revokedAt expiresAt")
        .lean();
      if (latest?.deviceIdentityHash && latest.deviceIdentityHash !== deviceIdentityHash) {
        throw new CustomerDeviceIdentityBindingError(
          "This session is already bound to another Android device. Verify your phone number again on this device.",
          "CUSTOMER_DEVICE_IDENTITY_ALREADY_BOUND",
          409,
        );
      }
      throw new CustomerDeviceIdentityBindingError(
        "The customer session changed while device identity was being bound. Please retry.",
        "CUSTOMER_DEVICE_SESSION_CHANGED",
        409,
      );
    }
  }

  return {
    accessToken: createAccessToken(customer._id.toString(), session._id.toString()),
    refreshToken: normalizedRefreshToken,
    customer: getCustomerResponse(customer),
    deviceIdentityVerified: Boolean(deviceIdentityHash),
  };
};

export const refreshSession = async (
  refreshToken: string,
  androidId?: string,
) => {
  const normalizedRefreshToken = String(refreshToken ?? "").trim();
  if (!normalizedRefreshToken) {
    throw new CustomerSessionRefreshError(
      "Refresh token is required.",
      "CUSTOMER_SESSION_INVALID",
      401,
    );
  }

  const oldHash = hashValue(normalizedRefreshToken);
  const now = new Date();
  const mongoSession = await mongoose.startSession();
  let refreshResult: {
    accessToken: string;
    refreshToken: string;
    customer: ReturnType<typeof getCustomerResponse>;
    deviceIdentityVerified: boolean;
  } | null = null;

  try {
    await mongoSession.withTransaction(async () => {
      refreshResult = null;
      const session = await CustomerSession.findOne({
        refreshTokenHash: oldHash,
        revokedAt: null,
        expiresAt: { $gt: now },
      }).session(mongoSession);

      if (!session) {
        throw new CustomerSessionRefreshError(
          "Refresh session expired or revoked.",
          "CUSTOMER_SESSION_INVALID",
          401,
        );
      }

      const customer = await Customer.findById(session.customerId).session(mongoSession);
      if (!customer || !customer.active) {
        throw new CustomerSessionRefreshError(
          "Customer account is unavailable.",
          "CUSTOMER_SESSION_INVALID",
          401,
        );
      }

      // A missing, invalid, or temporarily unavailable Android ID must not
      // block ordinary authenticated refresh. However, only a successfully
      // calculated HMAC may verify or create the session's device binding.
      let incomingDeviceIdentityHash: string | null = null;
      if (typeof androidId === "string" && androidId.trim()) {
        try {
          incomingDeviceIdentityHash = hashPhoneNumberOfferAndroidId(androidId);
        } catch {
          incomingDeviceIdentityHash = null;
        }
      }

      let resolvedDeviceIdentityHash = session.deviceIdentityHash ?? null;
      let deviceIdentityVerifiedAt: Date | null | undefined;

      const deviceIdentityDecision = compareCustomerSessionDeviceIdentity(
        resolvedDeviceIdentityHash,
        incomingDeviceIdentityHash,
      );

      if (deviceIdentityDecision === "match" || deviceIdentityDecision === "mismatch") {
        if (deviceIdentityDecision === "mismatch") {
          // This happens before any revocation/rotation write. The original
          // session remains active and bound to its original device.
          throw new CustomerDeviceIdentityBindingError(
            "This customer session is already bound to another Android device. Verify your phone number again on this device.",
            "CUSTOMER_DEVICE_IDENTITY_ALREADY_BOUND",
            409,
          );
        }
        deviceIdentityVerifiedAt = now;
      } else if (deviceIdentityDecision === "bind" && incomingDeviceIdentityHash) {
        const boundSession = await CustomerSession.findOneAndUpdate(
          {
            _id: session._id,
            refreshTokenHash: oldHash,
            revokedAt: null,
            expiresAt: { $gt: now },
            $or: [
              { deviceIdentityHash: { $exists: false } },
              { deviceIdentityHash: null },
            ],
          },
          {
            $set: {
              deviceIdentityHash: incomingDeviceIdentityHash,
              deviceIdentityVerifiedAt: now,
              lastUsedAt: now,
            },
          },
          { new: true, runValidators: true, session: mongoSession },
        );

        if (!boundSession) {
          const latest = await CustomerSession.findById(session._id)
            .session(mongoSession)
            .select("deviceIdentityHash")
            .lean();
          if (latest?.deviceIdentityHash && latest.deviceIdentityHash !== incomingDeviceIdentityHash) {
            throw new CustomerDeviceIdentityBindingError(
              "This customer session is already bound to another Android device. Verify your phone number again on this device.",
              "CUSTOMER_DEVICE_IDENTITY_BINDING_CONFLICT",
              409,
            );
          }
          if (!latest?.deviceIdentityHash) {
            throw new CustomerSessionRefreshError(
              "The customer session changed during refresh. Please retry.",
              "CUSTOMER_SESSION_REFRESH_CONFLICT",
              409,
            );
          }
        }

        resolvedDeviceIdentityHash = incomingDeviceIdentityHash;
        deviceIdentityVerifiedAt = now;
      } else if (deviceIdentityDecision === "unverifiable" && resolvedDeviceIdentityHash) {
        // Do not rotate/revoke an already-bound session when Android ID is
        // temporarily unavailable. Issue a fresh access token for the SAME
        // session and retain the same refresh token, so normal authenticated
        // checkout continues without transferring or invalidating the original
        // session. Restricted Phone Number Offers fail closed until the ID is
        // available and matches again.
        const unverifiedSession = await CustomerSession.findOneAndUpdate(
          {
            _id: session._id,
            refreshTokenHash: oldHash,
            revokedAt: null,
            expiresAt: { $gt: now },
          },
          {
            $set: {
              deviceIdentityVerifiedAt: null,
              lastUsedAt: now,
            },
          },
          { new: true, session: mongoSession },
        );

        if (!unverifiedSession) {
          throw new CustomerSessionRefreshError(
            "The customer session changed while device identity was unavailable. Please retry.",
            "CUSTOMER_SESSION_REFRESH_CONFLICT",
            409,
          );
        }

        refreshResult = {
          accessToken: createAccessToken(
            customer._id.toString(),
            session._id.toString(),
          ),
          refreshToken: normalizedRefreshToken,
          customer: getCustomerResponse(customer),
          deviceIdentityVerified: false,
        };
        return;
      }

      // Atomically claim the old refresh token. Concurrent refresh attempts
      // cannot both rotate one session, and a device mismatch never reaches
      // this write. The transaction also rolls back if new-session creation
      // fails, leaving the original session usable.
      const claimedSession = await CustomerSession.findOneAndUpdate(
        {
          _id: session._id,
          refreshTokenHash: oldHash,
          revokedAt: null,
          expiresAt: { $gt: now },
        },
        {
          $set: {
            revokedAt: now,
            lastUsedAt: now,
          },
        },
        { new: true, session: mongoSession },
      );

      if (!claimedSession) {
        throw new CustomerSessionRefreshError(
          "This refresh token has already been used. Please retry with the latest session.",
          "CUSTOMER_SESSION_REFRESH_CONFLICT",
          409,
        );
      }

      const newRefreshToken = generateRefreshToken();
      const nextSession = new CustomerSession({
        customerId: customer._id,
        refreshTokenHash: hashValue(newRefreshToken),
        ...(resolvedDeviceIdentityHash
          ? {
              deviceIdentityHash: resolvedDeviceIdentityHash,
              ...(deviceIdentityVerifiedAt !== undefined
                ? { deviceIdentityVerifiedAt }
                : {}),
            }
          : {}),
        expiresAt: getRefreshExpiry(),
        revokedAt: null,
        lastUsedAt: now,
      });
      await nextSession.save({ session: mongoSession });

      refreshResult = {
        accessToken: createAccessToken(
          customer._id.toString(),
          nextSession._id.toString(),
        ),
        refreshToken: newRefreshToken,
        customer: getCustomerResponse(customer),
        deviceIdentityVerified: Boolean(
          resolvedDeviceIdentityHash && deviceIdentityVerifiedAt instanceof Date,
        ),
      };
    });
  } finally {
    await mongoSession.endSession();
  }

  if (!refreshResult) {
    throw new CustomerSessionRefreshError(
      "Session refresh did not complete.",
      "CUSTOMER_SESSION_REFRESH_FAILED",
      503,
    );
  }
  return refreshResult;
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