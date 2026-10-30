import mongoose from "mongoose";
import { normalizeCouponCode } from "./coupon.rules.js";
import { CouponCodeScopeLock } from "./couponCodeScopeLock.model.js";

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === "object" && error !== null && "code" in error && (error as { code?: unknown }).code === 11000;

/**
 * Ensure the per-code mutex document exists before opening a transaction.
 * Creating an unused lock row is harmless and does not reserve/release a
 * coupon code. If concurrent first writers race on _id, the loser verifies
 * the winner's row and proceeds to acquire it transactionally.
 */
export const ensureCouponCodeScopeLocks = async (codes: string[]): Promise<string[]> => {
  const normalizedCodes = [...new Set(codes.map(normalizeCouponCode).filter(Boolean))].sort();
  for (const code of normalizedCodes) {
    try {
      await CouponCodeScopeLock.updateOne(
        { _id: code },
        { $setOnInsert: { revision: 0 } },
        { upsert: true, setDefaultsOnInsert: true },
      );
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      const existing = await CouponCodeScopeLock.findById(code).select("_id").lean();
      if (!existing) throw error;
    }
  }
  return normalizedCodes;
};

/**
 * Acquire deterministic per-code write locks inside the same MongoDB
 * transaction that creates/updates the coupon. All writers lock sorted codes
 * in the same order to avoid lock-order deadlocks. Concurrent transactions
 * updating the same lock document receive MongoDB write conflicts; the
 * driver's withTransaction retry then reruns the conflict query against the
 * committed coupon state.
 */
export const acquireCouponCodeScopeLocks = async (
  session: mongoose.ClientSession,
  normalizedCodes: string[],
): Promise<void> => {
  for (const code of [...new Set(normalizedCodes.map(normalizeCouponCode).filter(Boolean))].sort()) {
    const result = await CouponCodeScopeLock.updateOne(
      { _id: code },
      { $inc: { revision: 1 } },
      { session },
    );
    if (result.matchedCount !== 1) {
      throw new Error(`Coupon code scope lock is missing for ${code}; retry the operation`);
    }
  }
};
