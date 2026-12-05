import assert from "node:assert/strict";
import crypto from "node:crypto";
import test from "node:test";

import { normalizeCustomerPhone } from "../customerCodRestriction.service.js";
import CustomerSession from "../customerSession.model.js";
import {
  CLAIM_OTP_SCRIPT,
  FINALIZE_OTP_CLAIM_SCRIPT,
  INSPECT_OTP_SCRIPT,
  MARK_OTP_DELIVERY_SCRIPT,
  RELEASE_OTP_CLAIM_SCRIPT,
  RENEW_OTP_CLAIM_SCRIPT,
  RESERVE_OTP_SEND_SCRIPT,
  ROLLBACK_OTP_SEND_SCRIPT,
  claimCustomerOtp,
  finalizeCustomerOtpClaim,
  inspectCustomerOtp,
  markCustomerOtpDelivery,
  reserveCustomerOtpSend,
  rollbackCustomerOtpSend,
  renewCustomerOtpClaim,
  getCustomerOtpClaimLeaseMs,
  getCustomerOtpRedisRetentionSeconds,
} from "../customerOtp.redis.js";
import {
  formatSixDigitOtp,
  generateCustomerOtp,
  hashCustomerOtp,
  deriveCustomerOtpRefreshToken,
  isDefiniteFast2SmsRejection,
} from "../customerOtp.utils.js";

test("six-digit OTP formatting preserves leading zeroes", () => {
  assert.equal(formatSixDigitOtp(0), "000000");
  assert.equal(formatSixDigitOtp(46), "000046");
  assert.equal(formatSixDigitOtp(382), "000382");
  assert.equal(formatSixDigitOtp(999_999), "999999");
  assert.throws(() => formatSixDigitOtp(1_000_000), RangeError);
});

test("secure OTP generator always returns exactly six numeric digits", () => {
  for (let index = 0; index < 1_000; index += 1) {
    assert.match(generateCustomerOtp(), /^\d{6}$/);
  }
});

test("OTP hash is SHA-256 and does not store the plaintext code", () => {
  const hash = hashCustomerOtp("000046");
  assert.match(hash, /^[a-f0-9]{64}$/);
  assert.notEqual(hash, "000046");
  assert.equal(hash, crypto.createHash("sha256").update("000046").digest("hex"));
});

test("Indian phone variants normalize to the same canonical Redis suffix", () => {
  assert.equal(normalizeCustomerPhone("7739201973"), "7739201973");
  assert.equal(normalizeCustomerPhone("+917739201973"), "7739201973");
  assert.equal(normalizeCustomerPhone("917739201973"), "7739201973");
});

test("Redis OTP record retention defaults to 1800 seconds", () => {
  const previous = process.env.CUSTOMER_OTP_REDIS_RETENTION_SECONDS;
  delete process.env.CUSTOMER_OTP_REDIS_RETENTION_SECONDS;
  assert.equal(getCustomerOtpRedisRetentionSeconds(), 1_800);
  if (previous !== undefined) {
    process.env.CUSTOMER_OTP_REDIS_RETENTION_SECONDS = previous;
  }
});

test("OTP state transitions are executed atomically by Redis Lua scripts", () => {
  assert.match(INSPECT_OTP_SCRIPT, /return 'MISSING'/);
  assert.match(INSPECT_OTP_SCRIPT, /return 'EXPIRED'/);
  assert.match(RESERVE_OTP_SEND_SCRIPT, /redis\.call\('GET'/);
  assert.match(RESERVE_OTP_SEND_SCRIPT, /redis\.call\('SET'.*'EX'/s);
  assert.match(RESERVE_OTP_SEND_SCRIPT, /COOLDOWN/);
  assert.match(RESERVE_OTP_SEND_SCRIPT, /claimExpiresAt > redisNow/);
  assert.match(RESERVE_OTP_SEND_SCRIPT, /claimPreviousStatus/);

  assert.match(MARK_OTP_DELIVERY_SCRIPT, /record\.requestId ~= ARGV\[1\]/);
  assert.match(ROLLBACK_OTP_SEND_SCRIPT, /record\.requestId ~= ARGV\[1\]/);
  assert.match(ROLLBACK_OTP_SEND_SCRIPT, /redis\.call\('DEL'/);
  assert.match(CLAIM_OTP_SCRIPT, /now >= tonumber\(record\.expiresAt/);
  assert.match(CLAIM_OTP_SCRIPT, /record\.attempts = attempts/);
  assert.match(CLAIM_OTP_SCRIPT, /record\.status = 'claimed'/);
  assert.doesNotMatch(CLAIM_OTP_SCRIPT, /redis\.call\('DEL'/);
  assert.match(FINALIZE_OTP_CLAIM_SCRIPT, /record\.claimId ~= ARGV\[2\]/);
  assert.match(FINALIZE_OTP_CLAIM_SCRIPT, /record\.status = 'consumed'/);
  assert.match(FINALIZE_OTP_CLAIM_SCRIPT, /tonumber\(ARGV\[3\]\)/);
  assert.match(RELEASE_OTP_CLAIM_SCRIPT, /record\.requestId ~= ARGV\[1\]/);
});

test("Fast2SMS explicit rejections roll back; ambiguous outcomes keep OTP usable", () => {
  assert.equal(isDefiniteFast2SmsRejection({ providerRejected: true }), true);
  assert.equal(isDefiniteFast2SmsRejection({ response: { status: 400 } }), true);
  assert.equal(isDefiniteFast2SmsRejection({ response: { status: 429 } }), true);
  assert.equal(isDefiniteFast2SmsRejection({ response: { status: 408 } }), false);
  assert.equal(isDefiniteFast2SmsRejection({ response: { status: 500 } }), false);
  assert.equal(isDefiniteFast2SmsRejection({ code: "ECONNABORTED" }), false);
});


test("OTP refresh token derivation is stable for one request and unique per OTP request", () => {
  const secret = "unit-test-secret-not-used-in-deployment";
  const first = deriveCustomerOtpRefreshToken(secret, "otp-request-a", "customer-a");
  assert.equal(first, deriveCustomerOtpRefreshToken(secret, "otp-request-a", "customer-a"));
  assert.notEqual(first, deriveCustomerOtpRefreshToken(secret, "otp-request-b", "customer-a"));
  assert.notEqual(first, deriveCustomerOtpRefreshToken(secret, "otp-request-a", "customer-b"));
  assert.match(first, /^[a-f0-9]{96}$/);
});

test("verification claim leases recover stale claims and finalize idempotently", () => {
  assert.match(CLAIM_OTP_SCRIPT, /redis\.call\('TIME'\)/);
  assert.match(CLAIM_OTP_SCRIPT, /claimExpiresAt > now/);
  assert.match(CLAIM_OTP_SCRIPT, /record\.claimExpiresAt = now \+ leaseMs/);
  assert.match(RENEW_OTP_CLAIM_SCRIPT, /record\.claimId ~= ARGV\[2\]/);
  assert.match(RENEW_OTP_CLAIM_SCRIPT, /redis\.call\('TIME'\)/);
  assert.match(RENEW_OTP_CLAIM_SCRIPT, /record\.claimExpiresAt =/);
  assert.match(RENEW_OTP_CLAIM_SCRIPT, /claimExpiresAt or 0\) <= now/);
  assert.match(FINALIZE_OTP_CLAIM_SCRIPT, /record\.finalizedClaimId == ARGV\[2\]/);
  assert.match(FINALIZE_OTP_CLAIM_SCRIPT, /claimExpiresAt or 0\) <= now/);
  assert.match(FINALIZE_OTP_CLAIM_SCRIPT, /record\.status = 'consumed'/);
  assert.match(FINALIZE_OTP_CLAIM_SCRIPT, /tonumber\(ARGV\[3\]\)/);
  assert.match(RELEASE_OTP_CLAIM_SCRIPT, /record\.claimId ~= ARGV\[2\]/);
  assert.equal(getCustomerOtpClaimLeaseMs() >= 10_000, true);
  assert.equal(getCustomerOtpClaimLeaseMs() <= 300_000, true);
});

test("OTP session persistence has a unique request identity index", () => {
  const indexes = CustomerSession.schema.indexes();
  assert.equal(
    indexes.some(([keys, options]) =>
      Object.keys(keys).length === 1 &&
      keys.otpRequestId === 1 &&
      options.unique === true &&
      options.sparse === true,
    ),
    true,
  );
});

test("OTP Redis access fails closed when REDIS_URL is missing", async () => {
  const previousRedisUrl = process.env.REDIS_URL;
  delete process.env.REDIS_URL;
  try {
    const { getRedisClient, RedisOtpUnavailableError } = await import("../../../lib/redisClient.js");
    await assert.rejects(
      () => getRedisClient(),
      (error: unknown) => error instanceof RedisOtpUnavailableError,
    );
  } finally {
    if (previousRedisUrl === undefined) delete process.env.REDIS_URL;
    else process.env.REDIS_URL = previousRedisUrl;
  }
});

const redisTestUrl = process.env.CUSTOMER_OTP_TEST_REDIS_URL;
test(
  "Redis OTP scripts enforce atomic send, expiry, attempts, rollback and single-use claims",
  { skip: !redisTestUrl },
  async () => {
    const previousRedisUrl = process.env.REDIS_URL;
    const previousRetention = process.env.CUSTOMER_OTP_REDIS_RETENTION_SECONDS;
    process.env.REDIS_URL = redisTestUrl;
    process.env.CUSTOMER_OTP_REDIS_RETENTION_SECONDS = "1800";

    const { randomInt, randomUUID } = await import("node:crypto");
    const phones = Array.from({ length: 9 }, () =>
      `7${String(randomInt(100_000_000, 999_999_999))}`,
    );
    const keys = phones.map((phone) => `otp:${phone}`);
    let redis: any = null;

    try {
      const { getRedisClient } = await import("../../../lib/redisClient.js");
      redis = await getRedisClient();
      await redis.del(keys);

      // Concurrent send attempts reserve a key once and apply cooldown atomically.
      const firstSendRequestId = randomUUID();
      const secondSendRequestId = randomUUID();
      const sends = await Promise.all([
        reserveCustomerOtpSend({
          normalizedPhone: phones[0],
          otpHash: hashCustomerOtp("000382"),
          expiresAt: Date.now() + 300_000,
          requestId: firstSendRequestId,
          cooldownMs: 30_000,
        }),
        reserveCustomerOtpSend({
          normalizedPhone: phones[0],
          otpHash: hashCustomerOtp("7291"),
          expiresAt: Date.now() + 300_000,
          requestId: secondSendRequestId,
          cooldownMs: 30_000,
        }),
      ]);
      assert.equal(sends.filter((result) => result.status === "reserved").length, 1);
      assert.equal(sends.filter((result) => result.status === "cooldown").length, 1);

      const currentRecord = JSON.parse((await redis.get(keys[0])) ?? "{}");
      assert.match(currentRecord.otpHash, /^[a-f0-9]{64}$/);
      assert.equal(Object.hasOwn(currentRecord, "otp"), false);
      assert.equal(typeof currentRecord.expiresAt, "number");
      assert.equal(typeof currentRecord.lastSentAt, "number");
      assert.equal(currentRecord.attempts, 0);
      assert.equal(typeof currentRecord.requestId, "string");
      assert.equal(currentRecord.status, "sending");
      const winningRequestId = sends[0].status === "reserved" ? firstSendRequestId : secondSendRequestId;
      assert.equal(currentRecord.requestId, winningRequestId);
      assert.equal(await redis.ttl(keys[0]), 1_800);

      // The five-attempt limit is enforced without losing concurrent increments.
      const wrongResults = await Promise.all(
        Array.from({ length: 5 }, () =>
          claimCustomerOtp({
            normalizedPhone: phones[0],
            otpHash: hashCustomerOtp("000000"),
            claimId: randomUUID(),
            maxAttempts: 5,
          }),
        ),
      );
      assert.equal(wrongResults.filter((result) => result.status === "invalid").length, 5);
      const afterAttempts = JSON.parse((await redis.get(keys[0])) ?? "{}");
      assert.equal(afterAttempts.attempts, 5);
      assert.equal(
        (await claimCustomerOtp({
          normalizedPhone: phones[0],
          otpHash: currentRecord.otpHash,
          claimId: randomUUID(),
          maxAttempts: 5,
        })).status,
        "max_attempts",
      );

      // A correct OTP has exactly one winner across concurrent verifies.
      const claimRequestId = randomUUID();
      await reserveCustomerOtpSend({
        normalizedPhone: phones[1],
        otpHash: hashCustomerOtp("000046"),
        expiresAt: Date.now() + 300_000,
        requestId: claimRequestId,
        cooldownMs: 0,
      });
      await markCustomerOtpDelivery(phones[1], claimRequestId, "delivered");
      const concurrentClaims = await Promise.all([
        claimCustomerOtp({
          normalizedPhone: phones[1],
          otpHash: hashCustomerOtp("000046"),
          claimId: randomUUID(),
          maxAttempts: 5,
        }),
        claimCustomerOtp({
          normalizedPhone: phones[1],
          otpHash: hashCustomerOtp("000046"),
          claimId: randomUUID(),
          maxAttempts: 5,
        }),
      ]);
      assert.equal(concurrentClaims.filter((result) => result.status === "claimed").length, 1);
      assert.equal(concurrentClaims.filter((result) => result.status === "already_claimed").length, 1);
      const winningClaim = concurrentClaims.find((result) => result.status === "claimed");
      if (!winningClaim || winningClaim.status !== "claimed") {
        throw new Error("Expected exactly one successful OTP claim");
      }
      const winnerRecord = JSON.parse((await redis.get(keys[1])) ?? "{}");
      const winnerClaimId = winnerRecord.claimId as string;
      assert.equal(
        (await reserveCustomerOtpSend({
          normalizedPhone: phones[1],
          otpHash: hashCustomerOtp("9182"),
          expiresAt: Date.now() + 300_000,
          requestId: randomUUID(),
          cooldownMs: 0,
        })).status,
        "verification_in_progress",
      );
      assert.equal(await finalizeCustomerOtpClaim(phones[1], winningClaim.requestId, winnerClaimId), true);
      assert.equal(
        (await claimCustomerOtp({
          normalizedPhone: phones[1],
          otpHash: hashCustomerOtp("000046"),
          claimId: randomUUID(),
          maxAttempts: 5,
        })).status,
        "consumed",
      );
      assert.equal(
        (await reserveCustomerOtpSend({
          normalizedPhone: phones[1],
          otpHash: hashCustomerOtp("9182"),
          expiresAt: Date.now() + 300_000,
          requestId: randomUUID(),
          cooldownMs: 0,
        })).status,
        "reserved",
      );

      // Expired records remain present and distinguish expiry from no request.
      const expiredRequestId = randomUUID();
      await reserveCustomerOtpSend({
        normalizedPhone: phones[2],
        otpHash: hashCustomerOtp("9182"),
        expiresAt: Date.now() - 1,
        requestId: expiredRequestId,
        cooldownMs: 0,
      });
      await markCustomerOtpDelivery(phones[2], expiredRequestId, "delivered");
      assert.equal(
        (await claimCustomerOtp({
          normalizedPhone: phones[2],
          otpHash: hashCustomerOtp("9182"),
          claimId: randomUUID(),
          maxAttempts: 5,
        })).status,
        "expired",
      );
      assert.notEqual(await redis.get(keys[2]), null);
      assert.equal(await inspectCustomerOtp(phones[2]), "expired");

      assert.equal(await inspectCustomerOtp(phones[3]), "missing");
      assert.equal(
        (await claimCustomerOtp({
          normalizedPhone: phones[3],
          otpHash: hashCustomerOtp("000000"),
          claimId: randomUUID(),
          maxAttempts: 5,
        })).status,
        "missing",
      );

      // A delayed failure from an old send cannot roll back a newer request.
      await reserveCustomerOtpSend({
        normalizedPhone: phones[4],
        otpHash: hashCustomerOtp("000382"),
        expiresAt: Date.now() + 300_000,
        requestId: "older-request",
        cooldownMs: 0,
      });
      await redis.set(
        keys[4],
        JSON.stringify({
          otpHash: hashCustomerOtp("7291"),
          expiresAt: Date.now() + 300_000,
          lastSentAt: Date.now(),
          attempts: 0,
          requestId: "newer-request",
          status: "sending",
        }),
        { EX: 1_800 },
      );
      assert.equal(await rollbackCustomerOtpSend(phones[4], "older-request"), false);
      assert.equal(JSON.parse((await redis.get(keys[4])) ?? "{}").requestId, "newer-request");

      // Expired claims are atomically recoverable by a new owner. The old
      // claim cannot finalize after takeover, and the active claim can safely
      // finalize repeatedly without reopening the OTP.
      const leaseRequestId = randomUUID();
      await reserveCustomerOtpSend({
        normalizedPhone: phones[5],
        otpHash: hashCustomerOtp("000046"),
        expiresAt: Date.now() + 300_000,
        requestId: leaseRequestId,
        cooldownMs: 0,
      });
      await markCustomerOtpDelivery(phones[5], leaseRequestId, "delivered");
      const firstClaimId = randomUUID();
      const firstClaimAt = Date.now();
      const firstClaim = await claimCustomerOtp({
        normalizedPhone: phones[5],
        otpHash: hashCustomerOtp("000046"),
        claimId: firstClaimId,
        now: firstClaimAt,
        maxAttempts: 5,
        claimLeaseMs: 1_000,
      });
      assert.equal(firstClaim.status, "claimed");
      assert.equal(await renewCustomerOtpClaim(phones[5], leaseRequestId, firstClaimId, 1_000), true);
      assert.equal(
        (await claimCustomerOtp({
          normalizedPhone: phones[5],
          otpHash: hashCustomerOtp("000046"),
          claimId: randomUUID(),
          now: Date.now(),
          maxAttempts: 5,
          claimLeaseMs: 1_000,
        })).status,
        "already_claimed",
      );
      const secondClaimId = randomUUID();
      const recoveredClaim = await claimCustomerOtp({
        normalizedPhone: phones[5],
        otpHash: hashCustomerOtp("000046"),
        claimId: secondClaimId,
        now: Date.now() + 2_000,
        maxAttempts: 5,
        claimLeaseMs: 1_000,
      });
      assert.equal(recoveredClaim.status, "claimed");
      assert.equal(await finalizeCustomerOtpClaim(phones[5], leaseRequestId, firstClaimId), false);
      assert.equal(await finalizeCustomerOtpClaim(phones[5], leaseRequestId, secondClaimId), true);
      assert.equal(await finalizeCustomerOtpClaim(phones[5], leaseRequestId, secondClaimId), true);

      // An ambiguous provider result marks the reservation unknown without
      // discarding its hash; the exact code remains verifiable.
      const unknownDeliveryRequestId = randomUUID();
      await reserveCustomerOtpSend({
        normalizedPhone: phones[7],
        otpHash: hashCustomerOtp("000382"),
        expiresAt: Date.now() + 300_000,
        requestId: unknownDeliveryRequestId,
        cooldownMs: 0,
      });
      assert.equal(
        await markCustomerOtpDelivery(phones[7], unknownDeliveryRequestId, "delivery_unknown"),
        "updated",
      );
      const unknownDeliveryRecord = JSON.parse((await redis.get(keys[7])) ?? "{}");
      assert.equal(unknownDeliveryRecord.status, "delivery_unknown");
      assert.equal(unknownDeliveryRecord.otpHash, hashCustomerOtp("000382"));
      assert.equal(Object.hasOwn(unknownDeliveryRecord, "otp"), false);
      assert.equal(
        (await claimCustomerOtp({
          normalizedPhone: phones[7],
          otpHash: hashCustomerOtp("000382"),
          claimId: randomUUID(),
          maxAttempts: 5,
        })).status,
        "claimed",
      );

      // A stale claim no longer blocks a resend after its bounded lease and
      // the normal resend cooldown have both elapsed.
      const staleReservationRequestId = randomUUID();
      await reserveCustomerOtpSend({
        normalizedPhone: phones[8],
        otpHash: hashCustomerOtp("7291"),
        expiresAt: Date.now() + 300_000,
        requestId: staleReservationRequestId,
        cooldownMs: 0,
      });
      await markCustomerOtpDelivery(phones[8], staleReservationRequestId, "delivered");
      const staleReservationClaimId = randomUUID();
      await claimCustomerOtp({
        normalizedPhone: phones[8],
        otpHash: hashCustomerOtp("7291"),
        claimId: staleReservationClaimId,
        maxAttempts: 5,
        claimLeaseMs: 1_000,
      });
      await new Promise((resolve) => setTimeout(resolve, 1_100));
      assert.equal(
        await renewCustomerOtpClaim(phones[8], staleReservationRequestId, staleReservationClaimId, 1_000),
        false,
      );
      assert.equal(
        await finalizeCustomerOtpClaim(phones[8], staleReservationRequestId, staleReservationClaimId),
        false,
      );
      const replacementRequestId = randomUUID();
      assert.equal(
        (await reserveCustomerOtpSend({
          normalizedPhone: phones[8],
          otpHash: hashCustomerOtp("9182"),
          expiresAt: Date.now() + 300_000,
          requestId: replacementRequestId,
          cooldownMs: 0,
        })).status,
        "reserved",
      );
      assert.equal(JSON.parse((await redis.get(keys[8])) ?? "{}").requestId, replacementRequestId);

      // Redis EX retention removes the key after its independent retention period.
      await reserveCustomerOtpSend({
        normalizedPhone: phones[6],
        otpHash: hashCustomerOtp("000382"),
        expiresAt: Date.now() + 300_000,
        requestId: randomUUID(),
        cooldownMs: 0,
      });
      assert.equal(await redis.ttl(keys[6]), 1_800);
      await redis.expire(keys[6], 1);
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      assert.equal(await redis.get(keys[6]), null);
    } finally {
      if (redis) {
        await redis.del(keys).catch(() => undefined);
        await redis.quit().catch(() => undefined);
      }
      if (previousRedisUrl === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = previousRedisUrl;
      if (previousRetention === undefined) {
        delete process.env.CUSTOMER_OTP_REDIS_RETENTION_SECONDS;
      } else {
        process.env.CUSTOMER_OTP_REDIS_RETENTION_SECONDS = previousRetention;
      }
    }
  },
);
