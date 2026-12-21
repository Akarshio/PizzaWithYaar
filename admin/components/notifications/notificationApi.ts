const API_BASE = "/api/backend/api/admin/notifications";
const SESSION_KEY = "pwy_admin_session";

const request = async <T,>(path: string, init: RequestInit = {}): Promise<T> => {
  const session = typeof window !== "undefined" ? window.sessionStorage.getItem(SESSION_KEY) : null;
  const response = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...(session ? { "X-Admin-Session": session } : {}),
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.success) throw new Error(result?.message ?? `Request failed (${response.status})`);
  return result.data as T;
};

export const notificationApi = {
  get: <T,>(path: string) => request<T>(path),
  post: <T,>(path: string, body: unknown) => request<T>(path, { method: "POST", body: JSON.stringify(body) }),
  put: <T,>(path: string, body: unknown) => request<T>(path, { method: "PUT", body: JSON.stringify(body) }),
  patch: <T,>(path: string, body: unknown) => request<T>(path, { method: "PATCH", body: JSON.stringify(body) }),
  cleanupAsset: (assetKey: string) => request<{ deleted: boolean; retained: boolean }>("/assets/cleanup", { method: "POST", body: JSON.stringify({ assetKey }) }),
};

export type Audience = {
  type: string;
  signupDays?: number;
  minOrders?: number;
  lifetimeSpend?: number;
  lapsedDays?: number;
  platform?: "android";
  city?: string;
  state?: string;
  pincode?: string;
  couponUsed?: string;
  productOrCategory?: string;
  fulfillmentType?: string;
};

export type Campaign = {
  _id: string;
  title: string;
  body: string;
  category: string;
  status: string;
  audience?: Audience;
  couponCode?: string;
  discountInfo?: string;
  ctaLabel?: string;
  ctaUrl?: string;
  appDestination?: string;
  scheduledAt?: string | null;
  sentAt?: string | null;
  recipientCount?: number;
  deviceCount?: number;
  deliveredCount?: number;
  acceptedByFcmCount?: number;
  deviceDeliveredCount?: number;
  queuedCount?: number;
  submittedToFcmCount?: number;
  failedCount?: number;
  allOutlets?: boolean;
  imageUrl?: string;
  imageAssetKey?: string;
  outletIds?: Array<{ _id: string; name: string; code: string }>;
};

export type UploadResult = { assetKey: string; imageUrl: string; size: number; contentType: string };

const blobToHex = (buffer: ArrayBuffer): string =>
  Array.from(new Uint8Array(buffer)).map(value => value.toString(16).padStart(2, "0")).join("");

const toWebp = async (file: File): Promise<{ blob: Blob; width: number; height: number }> => {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) throw new Error("Choose a JPEG, PNG or WebP image");
  const bitmap = await createImageBitmap(file);
  let width = bitmap.width;
  let height = bitmap.height;
  const longest = Math.max(width, height);
  if (longest > 1600) {
    const ratio = 1600 / longest;
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Image compression is not available in this browser");
  let blob: Blob | null = null;
  for (let attempt = 0; attempt < 8; attempt += 1) {
    canvas.width = width;
    canvas.height = height;
    context.clearRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const quality = [0.86, 0.8, 0.74, 0.68, 0.62, 0.56, 0.5, 0.44][attempt];
    blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/webp", quality));
    if (!blob || blob.type !== "image/webp") throw new Error("This browser could not convert the selected image to WebP");
    if (blob.size <= 350_000) break;
    width = Math.max(1, Math.round(width * 0.88));
    height = Math.max(1, Math.round(height * 0.88));
  }
  bitmap.close();
  if (!blob || blob.size > 350_000) throw new Error("Could not compress the image below 350 KB");
  return { blob, width, height };
};

export const uploadNotificationImage = async (file: File): Promise<UploadResult> => {
  const optimized = await toWebp(file);
  const sha256 = blobToHex(await crypto.subtle.digest("SHA-256", await optimized.blob.arrayBuffer()));
  const signed = await notificationApi.post<{ assetKey: string; uploadUrl: string; publicUrl: string; alreadyExists: boolean }>("/assets/upload-url", {
    sha256, width: optimized.width, height: optimized.height, size: optimized.blob.size,
  });
  if (!signed.alreadyExists) {
    const uploaded = await fetch(signed.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": "image/webp", "x-amz-meta-sha256": sha256, "Cache-Control": "public, max-age=31536000, immutable" },
      body: optimized.blob,
    });
    if (!uploaded.ok) throw new Error("Image upload to Cloudflare R2 failed");
  }
  return notificationApi.post<UploadResult>("/assets/commit", { assetKey: signed.assetKey, sha256 });
};
