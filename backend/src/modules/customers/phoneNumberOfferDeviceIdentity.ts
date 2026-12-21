import crypto from "node:crypto";

const DEVICE_ID_PATTERN = /^[0-9a-f]{16}$/i;
const MIN_SECRET_BYTES = 32;
const HMAC_NAMESPACE = "phone-number-offer-device:v1\0";

const readSecret = (): string | null => {
  const secret = process.env.PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET?.trim();
  if (!secret || Buffer.byteLength(secret, "utf8") < MIN_SECRET_BYTES) {
    return null;
  }
  return secret;
};

export const isPhoneNumberOfferDeviceHmacConfigured = (): boolean =>
  readSecret() !== null;

export const assertPhoneNumberOfferDeviceHmacConfigured = (): void => {
  if (!readSecret()) {
    throw new Error(
      `PHONE_NUMBER_OFFER_DEVICE_HMAC_SECRET must be configured with at least ${MIN_SECRET_BYTES} bytes before enabling Device Redemption Restriction`,
    );
  }
};

/**
 * Hash Android's app-scoped ANDROID_ID for Phone Number Offer enforcement.
 * The raw identifier is validated and used only in memory; it is never stored.
 * Missing server configuration returns null so login/non-restricted offers
 * continue working, while restricted offers fail closed because no hash binds
 * to the authenticated session.
 */
export const hashPhoneNumberOfferAndroidId = (
  androidId: string | null | undefined,
): string | null => {
  if (androidId == null || androidId.trim() === "") return null;
  const normalized = androidId.trim().toLowerCase();
  if (!DEVICE_ID_PATTERN.test(normalized)) {
    throw new Error("Android device identity is invalid");
  }

  const secret = readSecret();
  if (!secret) return null;

  return crypto
    .createHmac("sha256", secret)
    .update(HMAC_NAMESPACE, "utf8")
    .update(normalized, "utf8")
    .digest("hex");
};
export type CustomerDeviceIdentityRefreshDecision =
  | "bind"
  | "match"
  | "mismatch"
  | "unverifiable";

/** Pure comparison used before any refresh-token rotation write. */
export const compareCustomerSessionDeviceIdentity = (
  storedHash: string | null | undefined,
  incomingHash: string | null | undefined,
): CustomerDeviceIdentityRefreshDecision => {
  if (!incomingHash) return "unverifiable";
  if (!storedHash) return "bind";
  return storedHash === incomingHash ? "match" : "mismatch";
};

/**
 * Legacy sessions with a hash but no verification marker predate temporary
 * unverifiable refresh handling and remain trusted. Explicit null means the
 * latest refresh had no usable native ID, so restricted offers must fail closed.
 */
export const getVerifiedCustomerSessionDeviceIdentityHash = (
  session: {
    deviceIdentityHash?: string | null;
    deviceIdentityVerifiedAt?: Date | null;
  } | null | undefined,
): string | null => {
  if (!session || session.deviceIdentityVerifiedAt === null) return null;
  return session.deviceIdentityHash ?? null;
};

