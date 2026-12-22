import { createHash } from "crypto";
import { getRedisClient } from "./redisClient.js";

const CACHE_PREFIX = "pwy:insights:v1";

export type InsightsCacheModule =
  | "my-feed"
  | "funnel"
  | "kitchen-efficiency"
  | "customers"
  | "loyalty-customers"
  | "offers";

const resolveTtlSeconds = (preset: string): number => {
  if (preset === "today_so_far") {
    return Number(process.env.INSIGHTS_CACHE_TODAY_TTL_SEC ?? 60);
  }
  return Number(process.env.INSIGHTS_CACHE_HISTORICAL_TTL_SEC ?? 300);
};

const buildInsightsCacheKey = (
  moduleName: InsightsCacheModule,
  params: Record<string, string | number | null | undefined>,
): string => {
  const normalizedEntries = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && value !== "")
    .sort(([a], [b]) => a.localeCompare(b));

  const digest = createHash("sha256")
    .update(JSON.stringify(normalizedEntries))
    .digest("hex")
    .slice(0, 24);

  const outletSegment = String(params.outletId || "all");
  const presetSegment = String(params.preset || "today_so_far");

  return `${CACHE_PREFIX}:${moduleName}:${outletSegment}:${presetSegment}:${digest}`;
};

/**
 * Fail-open Redis cache for read-only Business Insights reports.
 * If Redis is unavailable or REDIS_URL is unset, falls back directly to MongoDB.
 */
export const getOrSetInsightsCache = async <T>(
  moduleName: InsightsCacheModule,
  params: Record<string, string | number | null | undefined>,
  compute: () => Promise<T>,
): Promise<T> => {
  const ttlSeconds = resolveTtlSeconds(String(params.preset ?? "today_so_far"));
  if (!Number.isFinite(ttlSeconds) || ttlSeconds <= 0) {
    return compute();
  }

  const key = buildInsightsCacheKey(moduleName, params);

  try {
    const client = await getRedisClient();
    const cached = await client.get(key);
    if (cached) {
      return JSON.parse(cached) as T;
    }
  } catch {
    // Fail open: Redis outage must never break Business Insights reporting.
  }

  const fresh = await compute();

  try {
    const client = await getRedisClient();
    await client.set(key, JSON.stringify(fresh), { EX: Math.floor(ttlSeconds) });
  } catch {
    // Fail open on cache write error.
  }

  return fresh;
};
