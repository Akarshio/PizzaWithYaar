import { S3Client, PutObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";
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
