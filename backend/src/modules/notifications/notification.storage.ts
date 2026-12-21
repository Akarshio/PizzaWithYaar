import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import crypto from "node:crypto";

const endpoint = process.env.R2_ENDPOINT?.trim();
const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
const bucket = process.env.R2_BUCKET?.trim();
const publicBaseUrl = (process.env.R2_PUBLIC_BASE_URL?.trim() || "https://assets.pizzawithyaar.com").replace(/\/$/, "");

const getClient = (): S3Client => {
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error("R2 storage is not configured; text-only notifications remain available");
  }
  return new S3Client({ region: "auto", endpoint, credentials: { accessKeyId, secretAccessKey } });
};

export const notificationAssetKey = (sha256: string): string => {
  const hash = String(sha256 ?? "").trim().toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error("A valid SHA-256 image hash is required");
  return `webp/notifications/${hash}.webp`;
};

export const notificationAssetUrl = (key: string): string =>
  `${publicBaseUrl}/${key.replace(/^\/+/, "")}`;

const readObjectBytes = async (key: string): Promise<Buffer> => {
  const response = await getClient().send(new GetObjectCommand({ Bucket: bucket!, Key: key }));
  if (!response.Body) throw new Error("Uploaded notification image could not be read from R2");
  return Buffer.from(await response.Body.transformToByteArray());
};

const getWebpDimensions = (bytes: Buffer): { width: number; height: number } => {
  if (bytes.length < 30 || bytes.toString("ascii", 0, 4) !== "RIFF" || bytes.toString("ascii", 8, 12) !== "WEBP") {
    throw new Error("Uploaded image is not a valid WebP file");
  }
  const chunk = bytes.toString("ascii", 12, 16);
  let width = 0;
  let height = 0;
  if (chunk === "VP8X") {
    width = 1 + bytes.readUIntLE(24, 3);
    height = 1 + bytes.readUIntLE(27, 3);
  } else if (chunk === "VP8 ") {
    if (bytes.toString("hex", 23, 26) !== "9d012a") throw new Error("Invalid lossy WebP frame header");
    width = bytes.readUInt16LE(26) & 0x3fff;
    height = bytes.readUInt16LE(28) & 0x3fff;
  } else if (chunk === "VP8L") {
    if (bytes[20] !== 0x2f) throw new Error("Invalid lossless WebP frame header");
    const b1 = bytes[21];
    const b2 = bytes[22];
    const b3 = bytes[23];
    const b4 = bytes[24];
    width = 1 + (b1 | ((b2 & 0x3f) << 8));
    height = 1 + ((b2 >> 6) | (b3 << 2) | ((b4 & 0x0f) << 10));
  } else {
    throw new Error("Unsupported WebP encoding");
  }
  if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) {
    throw new Error("Invalid WebP image dimensions");
  }
  return { width, height };
};

export const createNotificationUpload = async (sha256: string) => {
  const key = notificationAssetKey(sha256);
  const client = getClient();
  try {
    const existing = await client.send(new HeadObjectCommand({ Bucket: bucket!, Key: key }));
    if (existing.ContentType !== "image/webp" || (existing.ContentLength ?? 0) <= 0 || (existing.ContentLength ?? 0) > 350_000) {
      throw new Error("Existing notification asset metadata is invalid");
    }
    await verifyNotificationAsset(key, sha256);
    return { assetKey: key, uploadUrl: "", publicUrl: notificationAssetUrl(key), alreadyExists: true };
  } catch (error) {
    const code = (error as { $metadata?: { httpStatusCode?: number }; name?: string }).$metadata?.httpStatusCode;
    const name = (error as { name?: string }).name;
    if (code !== 404 && name !== "NotFound" && name !== "NoSuchKey") throw error;
  }
  const uploadUrl = await getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: bucket!,
      Key: key,
      ContentType: "image/webp",
      CacheControl: "public, max-age=31536000, immutable",
      Metadata: { sha256: String(sha256).toLowerCase() },
    }),
    { expiresIn: 900 },
  );
  return { assetKey: key, uploadUrl, publicUrl: notificationAssetUrl(key), alreadyExists: false };
};

export const verifyNotificationAsset = async (assetKey: string, expectedHash: string) => {
  const key = notificationAssetKey(expectedHash);
  if (key !== assetKey) throw new Error("Notification asset key does not match its content hash");
  const result = await getClient().send(new HeadObjectCommand({ Bucket: bucket!, Key: key }));
  if (result.ContentType !== "image/webp") throw new Error("Uploaded notification image is not a WebP object");
  if (!result.ContentLength || result.ContentLength > 350_000) throw new Error("Optimized WebP must be at most 350 KB");
  const bytes = await readObjectBytes(key);
  if (bytes.length !== result.ContentLength) throw new Error("Uploaded notification image size could not be verified");
  const actualHash = crypto.createHash("sha256").update(bytes).digest("hex");
  if (actualHash !== expectedHash.toLowerCase()) throw new Error("Uploaded image content hash does not match its content-addressed asset key");
  const dimensions = getWebpDimensions(bytes);
  if (Math.max(dimensions.width, dimensions.height) > 1600) throw new Error("Optimized WebP dimensions must be at most 1600 px on the longest edge");
  if (String(result.Metadata?.sha256 ?? "").toLowerCase() !== expectedHash.toLowerCase()) {
    throw new Error("Uploaded image metadata hash does not match");
  }
  return { size: result.ContentLength, contentType: result.ContentType, ...dimensions };
};

export const deleteNotificationAsset = async (assetKey: string): Promise<void> => {
  if (!assetKey) return;
  await getClient().send(new DeleteObjectCommand({ Bucket: bucket!, Key: assetKey }));
};
