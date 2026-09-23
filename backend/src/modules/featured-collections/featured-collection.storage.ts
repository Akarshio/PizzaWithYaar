import {
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

const endpoint = process.env.R2_ENDPOINT?.trim();
const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim();
const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim();
const bucket = process.env.R2_BUCKET?.trim();
const publicBaseUrl =
  (process.env.R2_PUBLIC_BASE_URL?.trim() ||
    "https://assets.pizzawithyaar.com").replace(/\/$/, "");

const assertConfigured = () => {
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error("R2 storage is not configured");
  }
};

const getClient = () => {
  assertConfigured();

  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) {
    throw new Error("R2 storage is not configured");
  }

  return new S3Client({
    region: "auto",
    endpoint,
    credentials: { accessKeyId, secretAccessKey },
  });
};

export const buildFeaturedCollectionAssetKey = (
  collectionId: string,
  extension = "webp",
) => {
  const safeId = collectionId
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-");
  const safeExtension =
    extension.toLowerCase().replace(/[^a-z0-9]/g, "") || "webp";
  const stamp = new Date()
    .toISOString()
    .replace(/[-:TZ.]/g, "")
    .slice(0, 14);
  const random = Math.random().toString(36).slice(2, 8);

  return `webp/featured-collections/${safeId}/card-${stamp}-${random}.${safeExtension}`;
};

export const publicUrlForFeaturedCollectionKey = (assetKey: string) =>
  `${publicBaseUrl}/${assetKey.replace(/^\//, "")}`;

export const createFeaturedCollectionUploadUrl = async (
  assetKey: string,
  contentType: string,
) => {
  const client = getClient();
  if (!bucket) throw new Error("R2 bucket is not configured");

  return getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: bucket,
      Key: assetKey,
      ContentType: contentType,
    }),
    { expiresIn: 900 },
  );
};

export const assertFeaturedCollectionAssetExists = async (
  assetKey: string,
) => {
  const client = getClient();
  if (!bucket) throw new Error("R2 bucket is not configured");

  const result = await client.send(
    new HeadObjectCommand({
      Bucket: bucket,
      Key: assetKey,
    }),
  );

  return {
    size:
      typeof result.ContentLength === "number"
        ? result.ContentLength
        : undefined,
    contentType: result.ContentType,
  };
};
