import AnimatedHeroModel, {
  ANIMATED_HERO_MEDIA_TYPES,
  type AnimatedHeroMediaType,
  type AnimatedHeroRecord,
} from "./animated-hero.model.js";
import {
  assertAnimatedHeroAssetExists,
  buildAnimatedHeroAssetKey,
  createAnimatedHeroUploadUrl,
  publicUrlForKey,
} from "../app-config/r2.service.js";

const MEDIA_RULES: Record<
  AnimatedHeroMediaType,
  {
    extensions: string[];
    contentTypes: string[];
    maxBytes: number;
    prefix: string;
  }
> = {
  "lottie-json": {
    extensions: [".json"],
    contentTypes: ["application/json", "text/json"],
    maxBytes: 5 * 1024 * 1024,
    prefix: "lottie",
  },
  dotlottie: {
    extensions: [".lottie"],
    contentTypes: [
      "application/octet-stream",
      "application/zip",
      "application/x-zip-compressed",
    ],
    maxBytes: 10 * 1024 * 1024,
    prefix: "dotlottie",
  },
  gif: {
    extensions: [".gif"],
    contentTypes: ["image/gif"],
    maxBytes: 8 * 1024 * 1024,
    prefix: "gif",
  },
  mp4: {
    extensions: [".mp4"],
    contentTypes: ["video/mp4"],
    maxBytes: 25 * 1024 * 1024,
    prefix: "video",
  },
};

type AnimatedHeroInput = {
  id: string;
  name: string;
  enabled?: boolean;
  startsAt?: string;
  endsAt?: string;
  priority?: number;
};

type AnimatedHeroUpdate = Partial<Omit<AnimatedHeroInput, "id">>;

export type AnimatedHeroPublic = {
  id: string;
  name: string;
  enabled: boolean;
  active: boolean;
  mediaType: AnimatedHeroMediaType;
  mediaUrl: string;
  startsAt?: string;
  endsAt?: string;
  priority: number;
};

export type AnimatedHeroAdmin = AnimatedHeroPublic & {
  assetKey: string;
  contentType?: string;
};

export const isAnimatedHeroMediaType = (
  value: unknown,
): value is AnimatedHeroMediaType =>
  typeof value === "string" &&
  (ANIMATED_HERO_MEDIA_TYPES as readonly string[]).includes(value);

export function getMediaRule(mediaType: AnimatedHeroMediaType) {
  return MEDIA_RULES[mediaType];
}

function normalizeId(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9-]+/g, "-");
}

function parseTime(value?: string): number | null {
  if (!value?.trim()) return null;
  const time = new Date(value).getTime();
  return Number.isFinite(time) ? time : null;
}

function normalizeOptionalDate(
  value: string | undefined,
  fieldName: string,
): string | undefined {
  if (!value?.trim()) return undefined;

  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    throw new Error(`${fieldName} must be a valid date`);
  }

  return date.toISOString();
}

function normalizePriority(value: number | undefined): number {
  const priority = Number(value ?? 0);
  if (!Number.isFinite(priority)) {
    throw new Error("Priority must be a valid number");
  }
  return priority;
}

function validateWindow(startsAt?: string, endsAt?: string): void {
  const starts = parseTime(startsAt);
  const ends = parseTime(endsAt);

  if (starts !== null && ends !== null && starts > ends) {
    throw new Error("startsAt must be before endsAt");
  }
}

function isWithinWindow(item: AnimatedHeroRecord, now = Date.now()): boolean {
  if (!item.enabled || !item.assetKey || !item.mediaType) return false;

  const starts = parseTime(item.startsAt);
  const ends = parseTime(item.endsAt);

  if (starts !== null && now < starts) return false;
  if (ends !== null && now > ends) return false;

  return true;
}

function toPublic(item: AnimatedHeroRecord, active = false): AnimatedHeroPublic {
  if (!item.assetKey || !item.mediaType) {
    throw new Error("Animated hero media is missing");
  }

  return {
    id: item.id,
    name: item.name,
    enabled: item.enabled,
    active,
    mediaType: item.mediaType,
    mediaUrl: publicUrlForKey(item.assetKey),
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    priority: Number(item.priority ?? 0),
  };
}

function toAdmin(item: AnimatedHeroRecord): AnimatedHeroAdmin {
  return {
    id: item.id,
    name: item.name,
    enabled: item.enabled,
    active: isWithinWindow(item),
    mediaType: item.mediaType ?? "lottie-json",
    mediaUrl: item.assetKey ? publicUrlForKey(item.assetKey) : "",
    assetKey: item.assetKey ?? "",
    contentType: item.contentType,
    startsAt: item.startsAt,
    endsAt: item.endsAt,
    priority: Number(item.priority ?? 0),
  };
}

async function findById(id: string): Promise<AnimatedHeroRecord> {
  const item = await AnimatedHeroModel.findOne({ id: normalizeId(id) }).lean();

  if (!item) throw new Error("Animated hero not found");
  return item as AnimatedHeroRecord;
}

export async function getAnimatedHeroes(): Promise<AnimatedHeroAdmin[]> {
  const items = await AnimatedHeroModel.find()
    .sort({ priority: -1, createdAt: -1 })
    .lean();

  return items.map((item) => toAdmin(item as AnimatedHeroRecord));
}

export async function getActiveAnimatedHero(): Promise<AnimatedHeroPublic | null> {
  const items = await AnimatedHeroModel.find({ enabled: true })
    .sort({ priority: -1, createdAt: -1 })
    .lean();

  const active = items.find((item) =>
    isWithinWindow(item as AnimatedHeroRecord),
  );

  return active ? toPublic(active as AnimatedHeroRecord, true) : null;
}

export async function createAnimatedHero(data: AnimatedHeroInput) {
  const id = normalizeId(data.id);
  const name = data.name.trim();

  if (!id) throw new Error("Animated hero ID is required");
  if (!name) throw new Error("Animated hero name is required");
  if (await AnimatedHeroModel.exists({ id })) {
    throw new Error("An animated hero with this ID already exists");
  }

  const startsAt = normalizeOptionalDate(data.startsAt, "startsAt");
  const endsAt = normalizeOptionalDate(data.endsAt, "endsAt");
  validateWindow(startsAt, endsAt);

  const item = await AnimatedHeroModel.create({
    id,
    name,
    enabled: data.enabled !== false,
    startsAt,
    endsAt,
    priority: normalizePriority(data.priority),
  });

  return toAdmin(item.toObject() as AnimatedHeroRecord);
}

export async function updateAnimatedHero(
  id: string,
  data: AnimatedHeroUpdate,
) {
  const current = await findById(id);

  const startsAt =
    data.startsAt === undefined
      ? current.startsAt
      : normalizeOptionalDate(data.startsAt, "startsAt");
  const endsAt =
    data.endsAt === undefined
      ? current.endsAt
      : normalizeOptionalDate(data.endsAt, "endsAt");

  validateWindow(startsAt, endsAt);

  const name = data.name?.trim() || current.name;
  if (!name) throw new Error("Animated hero name is required");

  const saved = await AnimatedHeroModel.findOneAndUpdate(
    { id: current.id },
    {
      $set: {
        name,
        enabled: data.enabled ?? current.enabled,
        startsAt,
        endsAt,
        priority: normalizePriority(data.priority ?? current.priority),
      },
    },
    { new: true },
  ).lean();

  if (!saved) throw new Error("Animated hero could not be updated");
  return toAdmin(saved as AnimatedHeroRecord);
}

export async function deleteAnimatedHero(id: string): Promise<void> {
  const result = await AnimatedHeroModel.deleteOne({ id: normalizeId(id) });
  if (result.deletedCount === 0) throw new Error("Animated hero not found");
}

function normalizeContentType(mediaType: AnimatedHeroMediaType, contentType: string) {
  const normalized = contentType.trim().toLowerCase();
  const rule = getMediaRule(mediaType);

  if (!rule.contentTypes.includes(normalized)) {
    throw new Error(`Unsupported content type for ${mediaType}: ${normalized || "missing"}`);
  }

  return normalized;
}

export async function createAnimationUpload(
  id: string,
  mediaType: AnimatedHeroMediaType,
  contentType: string,
) {
  const item = await findById(id);
  const rule = getMediaRule(mediaType);
  const normalizedContentType = normalizeContentType(mediaType, contentType);
  const extension = rule.extensions[0].replace(".", "");
  const assetKey = buildAnimatedHeroAssetKey(item.id, rule.prefix, extension);

  const uploadUrl = await createAnimatedHeroUploadUrl(
    assetKey,
    normalizedContentType,
  );

  return {
    assetKey,
    uploadUrl,
    publicUrl: publicUrlForKey(assetKey),
    mediaType,
    contentType: normalizedContentType,
    maxBytes: rule.maxBytes,
  };
}

export async function commitAnimationUpload(
  id: string,
  mediaType: AnimatedHeroMediaType,
  assetKey: string,
) {
  const normalizedId = normalizeId(id);
  const item = await findById(normalizedId);
  const rule = getMediaRule(mediaType);
  const prefix = `${rule.prefix}/animated-hero/${normalizedId}/`;
  const extension = rule.extensions[0];

  if (!assetKey.startsWith(prefix) || !assetKey.toLowerCase().endsWith(extension)) {
    throw new Error("Invalid animated hero asset key for selected media type");
  }

  const metadata = await assertAnimatedHeroAssetExists(assetKey);
  if (typeof metadata.size === "number" && metadata.size > rule.maxBytes) {
    throw new Error(
      `Animated hero file is too large. Maximum size is ${Math.round(
        rule.maxBytes / (1024 * 1024),
      )} MB`,
    );
  }

  if (
    metadata.contentType &&
    !rule.contentTypes.includes(metadata.contentType.toLowerCase())
  ) {
    throw new Error("Uploaded asset has an unsupported content type");
  }

  const saved = await AnimatedHeroModel.findOneAndUpdate(
    { id: normalizedId },
    {
      $set: {
        assetKey,
        mediaType,
        contentType: metadata.contentType || undefined,
      },
    },
    { new: true },
  ).lean();

  if (!saved) throw new Error(`Animated hero ${item.id} could not be updated`);
  return toAdmin(saved as AnimatedHeroRecord);
}
