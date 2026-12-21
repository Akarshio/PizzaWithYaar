import { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand } from "@aws-sdk/client-s3";
import { randomUUID } from "node:crypto";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const endpoint = process.env.R2_ENDPOINT?.trim();
const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
const bucket = process.env.R2_BUCKET?.trim();
const publicBaseUrl = (process.env.R2_PUBLIC_BASE_URL?.trim() || "https://assets.pizzawithyaar.com").replace(/\/$/, "");

function assertConfigured(): void {
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error("R2 storage is not configured");
  }
}

function getClient(): S3Client {
  assertConfigured();

  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error("R2 storage is not configured");
  }

  return new S3Client({
    region: "auto",
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
  });
}

export function buildFestivalAssetKey(festivalId: string, extension = "webp"): string {
  const safeId = festivalId.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
  const safeExtension = extension.toLowerCase().replace(/[^a-z0-9]/g, "") || "webp";
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const random = Math.random().toString(36).slice(2, 8);
  return `webp/festivals/${safeId}/hero-${stamp}-${random}.${safeExtension}`;
}

export function publicUrlForKey(assetKey: string): string {
  return `${publicBaseUrl}/${assetKey.replace(/^\//, "")}`;
}

export async function createFestivalUploadUrl(assetKey: string, contentType: string): Promise<string> {
  const client = getClient();
  return getSignedUrl(
    client,
    new PutObjectCommand({ Bucket: bucket, Key: assetKey, ContentType: contentType }),
    { expiresIn: 900 },
  );
}

export async function assertFestivalAssetExists(assetKey: string): Promise<void> {
  const client = getClient();
  await client.send(new HeadObjectCommand({ Bucket: bucket, Key: assetKey }));
}

export function buildAnimatedHeroAssetKey(
  heroId: string,
  prefix = "lottie",
  extension = "json",
): string {
  const safeId = heroId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-");
  const safePrefix = prefix
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-") || "lottie";
  const safeExtension =
    extension.toLowerCase().replace(/[^a-z0-9]/g, "") || "json";
  const stamp = new Date()
    .toISOString()
    .replace(/[-:TZ.]/g, "")
    .slice(0, 14);
  const random = Math.random().toString(36).slice(2, 8);

  return `${safePrefix}/animated-hero/${safeId}/hero-${stamp}-${random}.${safeExtension}`;
}

export async function createAnimatedHeroUploadUrl(
  assetKey: string,
  contentType: string,
): Promise<string> {
  const client = getClient();
  return getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: bucket,
      Key: assetKey,
      ContentType: contentType,
    }),
    { expiresIn: 900 },
  );
}

export async function assertAnimatedHeroAssetExists(
  assetKey: string,
): Promise<{ size?: number; contentType?: string }> {
  const client = getClient();
  const result = await client.send(
    new HeadObjectCommand({ Bucket: bucket, Key: assetKey }),
  );

  return {
    size:
      typeof result.ContentLength === "number"
        ? result.ContentLength
        : undefined,
    contentType: result.ContentType,
  };
}


const MANUAL_PUSH_BANNER_MAX_BYTES = 500 * 1024;
const MANUAL_PUSH_BANNER_PREFIX = "webp/manual-push/";

export function buildManualPushBannerAssetKey(): string {
  return `${MANUAL_PUSH_BANNER_PREFIX}${Date.now()}-${randomUUID()}.webp`;
}

export async function createManualPushBannerUploadUrl(assetKey: string): Promise<string> {
  if (!assetKey.startsWith(MANUAL_PUSH_BANNER_PREFIX) || !assetKey.endsWith(".webp")) {
    throw new Error("Invalid manual push banner asset key");
  }

  const client = getClient();
  return getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: bucket,
      Key: assetKey,
      ContentType: "image/webp",
    }),
    { expiresIn: 900 },
  );
}

export async function assertManualPushBannerAsset(
  assetKey: string,
): Promise<{ size: number; contentType: string }> {
  if (
    !assetKey.startsWith(MANUAL_PUSH_BANNER_PREFIX) ||
    !assetKey.endsWith(".webp") ||
    assetKey.includes("..")
  ) {
    throw new Error("Invalid manual push banner asset key");
  }

  const client = getClient();
  const head = await client.send(
    new HeadObjectCommand({ Bucket: bucket, Key: assetKey }),
  );
  const size = Number(head.ContentLength ?? 0);
  const contentType = String(head.ContentType ?? "").split(";")[0].trim().toLowerCase();

  if (contentType !== "image/webp") {
    throw new Error("The uploaded push banner must be a WebP image");
  }
  if (size < 12 || size > MANUAL_PUSH_BANNER_MAX_BYTES) {
    throw new Error("The WebP push banner must be between 12 bytes and 500 KB");
  }

  // Verify the actual object header instead of trusting only its extension or
  // Content-Type metadata. Only the first 12 bytes are downloaded from R2.
  const object = await client.send(
    new GetObjectCommand({
      Bucket: bucket,
      Key: assetKey,
      Range: "bytes=0-11",
    }),
  );
  if (!object.Body) {
    throw new Error("Unable to verify the uploaded push banner");
  }

  const chunks: Buffer[] = [];
  for await (const chunk of object.Body as AsyncIterable<Uint8Array | Buffer | string>) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const header = Buffer.concat(chunks).subarray(0, 12);
  const validWebp =
    header.length >= 12 &&
    header.toString("ascii", 0, 4) === "RIFF" &&
    header.toString("ascii", 8, 12) === "WEBP";

  if (!validWebp) {
    throw new Error("The uploaded file does not contain valid WebP data");
  }

  return { size, contentType };
}
