export const REVIEW_PLAY_STORE_URL =
  "https://play.google.com/store/apps/details?id=com.pizzawithyaar&showAllReviews=true";

export const validateExternalRedirectUrl = (value: unknown): string | null => {
  const raw = String(value ?? "").trim();
  if (!raw) return null;
  if (raw.length > 2048) throw new Error("Redirect URL is too long");

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("Redirect URL must be a valid HTTPS URL");
  }

  if (parsed.protocol !== "https:" || !parsed.hostname || parsed.username || parsed.password) {
    throw new Error("Redirect URL must be a safe HTTPS destination");
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    hostname === "localhost" || hostname.endsWith(".localhost") ||
    hostname === "127.0.0.1" || hostname === "::1" ||
    hostname.startsWith("10.") || hostname.startsWith("192.168.") ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(hostname)
  ) {
    throw new Error("Private network redirect destinations are not allowed");
  }
  return parsed.toString();
};
