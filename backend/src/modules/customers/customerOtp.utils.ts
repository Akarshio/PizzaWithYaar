import crypto from "node:crypto";

export const formatSixDigitOtp = (value: number): string => {
  if (!Number.isInteger(value) || value < 0 || value > 999_999) {
    throw new RangeError("OTP random value must be between 0 and 999999");
  }

  return value.toString().padStart(6, "0");
};

export const generateCustomerOtp = (): string =>
  formatSixDigitOtp(crypto.randomInt(0, 1_000_000));

export const hashCustomerOtp = (otp: string): string =>
  crypto.createHash("sha256").update(otp).digest("hex");

export const isDefiniteFast2SmsRejection = (
  error: unknown,
): boolean => {
  if (!error || typeof error !== "object") {
    return false;
  }

  if ("providerRejected" in error && error.providerRejected === true) {
    return true;
  }

  if (!("response" in error) || !error.response || typeof error.response !== "object") {
    return false;
  }

  const status = "status" in error.response
    ? Number(error.response.status)
    : 0;

  // HTTP 408 and 5xx responses are treated as ambiguous: the provider may
  // have accepted the message before the response was lost or timed out.
  return status >= 400 && status < 500 && status !== 408;
};

/**
 * Derive the same refresh token when an OTP verification retries after an
 * uncertain MongoDB commit. The secret is supplied from backend config and
 * is never persisted or logged; output remains opaque to clients until auth.
 */
export const deriveCustomerOtpRefreshToken = (
  secret: string,
  otpRequestId: string,
  customerId: string,
): string =>
  crypto
    .createHmac("sha384", secret)
    .update(`customer-otp-session:v1:${customerId}:${otpRequestId}`)
    .digest("hex");
