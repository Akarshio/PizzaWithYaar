import { getRedisClient, RedisOtpUnavailableError } from "../../lib/redisClient";

export type CustomerOtpStatus =
  | "sending"
  | "delivered"
  | "delivery_unknown"
  | "claimed"
  | "consumed";

export interface CustomerOtpRecord {
  otpHash: string;
  expiresAt: number;
  lastSentAt: number;
  attempts: number;
  requestId: string;
  status: CustomerOtpStatus;
  claimId?: string;
  claimedAt?: number;
  claimExpiresAt?: number;
  claimPreviousStatus?: CustomerOtpStatus;
  finalizedClaimId?: string;
  previousRecord?: string;
  previousTtl?: number;
}

export type ReserveOtpResult =
  | { status: "reserved" }
  | { status: "cooldown"; retryAfterSeconds: number }
  | { status: "verification_in_progress" };

export type ClaimOtpResult =
  | { status: "claimed"; requestId: string }
  | { status: "missing" }
  | { status: "expired" }
  | { status: "invalid"; attempts: number; remainingAttempts: number }
  | { status: "max_attempts" }
  | { status: "already_claimed" }
  | { status: "consumed" };

const DEFAULT_RETENTION_SECONDS = 1_800;
const DEFAULT_CLAIM_LEASE_SECONDS = 90;

export const getCustomerOtpClaimLeaseMs = (): number => {
  const configured = Number(
    process.env.CUSTOMER_OTP_VERIFY_CLAIM_LEASE_SECONDS ??
      DEFAULT_CLAIM_LEASE_SECONDS,
  );
  const boundedSeconds = Number.isFinite(configured)
    ? Math.min(300, Math.max(10, Math.floor(configured)))
    : DEFAULT_CLAIM_LEASE_SECONDS;
  return boundedSeconds * 1_000;
};

export const getCustomerOtpRedisRetentionSeconds = (): number => {
  const configured = Number(
    process.env.CUSTOMER_OTP_REDIS_RETENTION_SECONDS ??
      DEFAULT_RETENTION_SECONDS,
  );

  // Keep enough retention to observe a full 5-minute OTP lifetime and retain
  // expired records for the configured 30-minute minimum.
  return Number.isInteger(configured) && configured >= DEFAULT_RETENTION_SECONDS
    ? configured
    : DEFAULT_RETENTION_SECONDS;
};

export const INSPECT_OTP_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 'MISSING' end
local record = cjson.decode(raw)
if tonumber(ARGV[1]) >= tonumber(record.expiresAt or 0) then return 'EXPIRED' end
return 'PRESENT'
`;

export const RESERVE_OTP_SEND_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
local now = tonumber(ARGV[1])
local cooldownMs = tonumber(ARGV[2])
local retentionSeconds = tonumber(ARGV[6])
local claimLeaseMs = tonumber(ARGV[7])
local redisTime = redis.call('TIME')
local redisNow = tonumber(redisTime[1]) * 1000 + math.floor(tonumber(redisTime[2]) / 1000)
local previousRecord = nil
local previousTtl = nil

if raw then
  local previous = cjson.decode(raw)
  -- Keep an active verification claim exclusive, but do not let a crashed
  -- worker block this phone beyond its bounded lease.
  if previous.status == 'claimed' then
    local claimedAt = tonumber(previous.claimedAt or 0)
    local claimExpiresAt = tonumber(previous.claimExpiresAt or (claimedAt + claimLeaseMs))
    if claimExpiresAt > redisNow then return { 'VERIFICATION_IN_PROGRESS' } end
    previous.status = previous.claimPreviousStatus or 'delivered'
    previous.claimId = nil
    previous.claimedAt = nil
    previous.claimExpiresAt = nil
    previous.claimPreviousStatus = nil
  end
  local lastSentAt = tonumber(previous.lastSentAt or 0)
  if lastSentAt > 0 then
    local remainingMs = cooldownMs - (now - lastSentAt)
    if remainingMs > 0 then
      return { 'COOLDOWN', tostring(math.max(1, math.ceil(remainingMs / 1000))) }
    end
  end

  -- Keep only the previous OTP state required for an exact failed-send rollback.
  previousRecord = cjson.encode({
    otpHash = previous.otpHash,
    expiresAt = previous.expiresAt,
    lastSentAt = previous.lastSentAt,
    attempts = previous.attempts or 0,
    requestId = previous.requestId,
    status = previous.status
  })
  previousTtl = redis.call('TTL', KEYS[1])
end

local record = {
  otpHash = ARGV[3],
  expiresAt = tonumber(ARGV[4]),
  lastSentAt = now,
  attempts = 0,
  requestId = ARGV[5],
  status = 'sending'
}

if previousRecord then
  record.previousRecord = previousRecord
  record.previousTtl = previousTtl
end

redis.call('SET', KEYS[1], cjson.encode(record), 'EX', retentionSeconds)
return { 'RESERVED' }
`;

export const MARK_OTP_DELIVERY_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local record = cjson.decode(raw)
if record.requestId ~= ARGV[1] then return 0 end
if record.status == 'claimed' or record.status == 'consumed' or record.status == ARGV[2] then return 2 end
if record.status ~= 'sending' then return 0 end

record.status = ARGV[2]
record.previousRecord = nil
record.previousTtl = nil
local ttl = redis.call('TTL', KEYS[1])
if ttl < 1 then ttl = tonumber(ARGV[3]) end
redis.call('SET', KEYS[1], cjson.encode(record), 'EX', ttl)
return 1
`;

export const ROLLBACK_OTP_SEND_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local record = cjson.decode(raw)
if record.requestId ~= ARGV[1] or record.status ~= 'sending' then return 0 end

if record.previousRecord then
  local ttl = tonumber(record.previousTtl or ARGV[2])
  if ttl < 1 then ttl = tonumber(ARGV[2]) end
  if ttl > tonumber(ARGV[2]) then ttl = tonumber(ARGV[2]) end
  redis.call('SET', KEYS[1], record.previousRecord, 'EX', ttl)
else
  redis.call('DEL', KEYS[1])
end
return 1
`;

export const CLAIM_OTP_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return { 'MISSING' } end
local record = cjson.decode(raw)
local redisTime = redis.call('TIME')
local now = tonumber(redisTime[1]) * 1000 + math.floor(tonumber(redisTime[2]) / 1000)
-- Optional explicit timestamp is only used by deterministic integration tests.
if ARGV[1] ~= '' then now = tonumber(ARGV[1]) end
local leaseMs = tonumber(ARGV[6])

if now >= tonumber(record.expiresAt or 0) then return { 'EXPIRED' } end
if record.status == 'consumed' then return { 'CONSUMED' } end

-- A verification claim is a lease, not a permanent lock. Older records from
-- the first Redis OTP release may not have claimExpiresAt; derive a bounded
-- expiry from claimedAt so those claims can also recover.
if record.status == 'claimed' then
  local claimedAt = tonumber(record.claimedAt or 0)
  local claimExpiresAt = tonumber(record.claimExpiresAt or (claimedAt + leaseMs))
  if claimExpiresAt > now then return { 'IN_PROGRESS' } end

  -- The prior worker's lease elapsed. Restore the pre-claim state and allow
  -- this atomic script to acquire a fresh claim for the same OTP request.
  record.status = record.claimPreviousStatus or 'delivered'
  record.claimId = nil
  record.claimedAt = nil
  record.claimExpiresAt = nil
  record.claimPreviousStatus = nil
end

local attempts = tonumber(record.attempts or 0)
local maxAttempts = tonumber(ARGV[4])
if attempts >= maxAttempts then return { 'MAX_ATTEMPTS' } end

if record.otpHash ~= ARGV[2] then
  attempts = attempts + 1
  record.attempts = attempts
  local ttl = redis.call('TTL', KEYS[1])
  if ttl < 1 then ttl = tonumber(ARGV[5]) end
  redis.call('SET', KEYS[1], cjson.encode(record), 'EX', ttl)
  return { 'INVALID', tostring(attempts), tostring(math.max(0, maxAttempts - attempts)) }
end

record.claimPreviousStatus = record.status or 'delivered'
record.status = 'claimed'
record.claimId = ARGV[3]
record.claimedAt = now
record.claimExpiresAt = now + leaseMs
record.finalizedClaimId = nil
record.previousRecord = nil
record.previousTtl = nil
local ttl = redis.call('TTL', KEYS[1])
if ttl < 1 then ttl = tonumber(ARGV[5]) end
redis.call('SET', KEYS[1], cjson.encode(record), 'EX', ttl)
return { 'CLAIMED', tostring(record.requestId), tostring(record.claimExpiresAt) }
`;

export const RENEW_OTP_CLAIM_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local record = cjson.decode(raw)
if record.requestId ~= ARGV[1] or record.claimId ~= ARGV[2] or record.status ~= 'claimed' then
  return 0
end

-- A worker must renew before its lease expires. A stale worker cannot
-- resurrect a lease after another verifier becomes eligible to recover it.
local redisTime = redis.call('TIME')
local now = tonumber(redisTime[1]) * 1000 + math.floor(tonumber(redisTime[2]) / 1000)
if tonumber(record.claimExpiresAt or 0) <= now then return 0 end
record.claimExpiresAt = now + tonumber(ARGV[3])
local ttl = redis.call('TTL', KEYS[1])
if ttl < 1 then ttl = tonumber(ARGV[4]) end
redis.call('SET', KEYS[1], cjson.encode(record), 'EX', ttl)
return 1
`;

export const FINALIZE_OTP_CLAIM_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local record = cjson.decode(raw)
if record.requestId ~= ARGV[1] then return 0 end

-- Repeating finalization for the same claim is safe and idempotent.
if record.status == 'consumed' and record.finalizedClaimId == ARGV[2] then
  return 1
end
if record.claimId ~= ARGV[2] or record.status ~= 'claimed' then
  return 0
end
local redisTime = redis.call('TIME')
local now = tonumber(redisTime[1]) * 1000 + math.floor(tonumber(redisTime[2]) / 1000)
if tonumber(record.claimExpiresAt or 0) <= now then return 0 end

record.status = 'consumed'
record.consumedAt = now
record.finalizedClaimId = ARGV[2]
record.claimId = nil
record.claimedAt = nil
record.claimExpiresAt = nil
record.claimPreviousStatus = nil
local ttl = redis.call('TTL', KEYS[1])
if ttl < 1 then ttl = tonumber(ARGV[3]) end
redis.call('SET', KEYS[1], cjson.encode(record), 'EX', ttl)
return 1
`;

export const RELEASE_OTP_CLAIM_SCRIPT = `
local raw = redis.call('GET', KEYS[1])
if not raw then return 0 end
local record = cjson.decode(raw)
if record.requestId ~= ARGV[1] or record.claimId ~= ARGV[2] or record.status ~= 'claimed' then
  return 0
end

record.status = record.claimPreviousStatus or 'delivered'
record.claimId = nil
record.claimedAt = nil
record.claimExpiresAt = nil
record.claimPreviousStatus = nil
local ttl = redis.call('TTL', KEYS[1])
if ttl < 1 then ttl = tonumber(ARGV[3]) end
redis.call('SET', KEYS[1], cjson.encode(record), 'EX', ttl)
return 1
`;

const runScript = async (
  script: string,
  key: string,
  args: string[],
): Promise<unknown> => {
  try {
    const client = await getRedisClient();
    const command = client.eval(script, {
      keys: [key],
      arguments: args,
    });

    // A Redis outage must not leave auth endpoints waiting indefinitely. If
    // the response is lost after Redis executes the script, state remains
    // fail-closed (e.g. a claim stays locked or an OTP remains reserved).
    return await new Promise<unknown>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new RedisOtpUnavailableError());
      }, 5_000);
      command.then(
        (result: unknown) => {
          clearTimeout(timeout);
          resolve(result);
        },
        () => {
          clearTimeout(timeout);
          reject(new RedisOtpUnavailableError());
        },
      );
    });
  } catch (error) {
    if (error instanceof RedisOtpUnavailableError) {
      throw error;
    }
    // Never expose Redis URLs, commands, arguments or stored OTP hashes.
    throw new RedisOtpUnavailableError();
  }
};

const resultArray = (result: unknown): string[] => {
  if (!Array.isArray(result)) {
    throw new RedisOtpUnavailableError();
  }
  return result.map((value) => String(value));
};

export const inspectCustomerOtp = async (
  normalizedPhone: string,
): Promise<"missing" | "expired" | "present"> => {
  const result = await runScript(
    INSPECT_OTP_SCRIPT,
    `otp:${normalizedPhone}`,
    [String(Date.now())],
  );

  if (result === "MISSING") return "missing";
  if (result === "EXPIRED") return "expired";
  if (result === "PRESENT") return "present";
  throw new RedisOtpUnavailableError();
};

export const reserveCustomerOtpSend = async (input: {
  normalizedPhone: string;
  otpHash: string;
  expiresAt: number;
  requestId: string;
  cooldownMs: number;
}): Promise<ReserveOtpResult> => {
  const retentionSeconds = getCustomerOtpRedisRetentionSeconds();
  const result = resultArray(
    await runScript(
      RESERVE_OTP_SEND_SCRIPT,
      `otp:${input.normalizedPhone}`,
      [
        String(Date.now()),
        String(input.cooldownMs),
        input.otpHash,
        String(input.expiresAt),
        input.requestId,
        String(retentionSeconds),
        String(getCustomerOtpClaimLeaseMs()),
      ],
    ),
  );

  if (result[0] === "COOLDOWN") {
    return {
      status: "cooldown",
      retryAfterSeconds: Math.max(1, Number(result[1]) || 1),
    };
  }

  if (result[0] === "VERIFICATION_IN_PROGRESS") {
    return { status: "verification_in_progress" };
  }

  if (result[0] !== "RESERVED") {
    throw new RedisOtpUnavailableError();
  }

  return { status: "reserved" };
};

export const markCustomerOtpDelivery = async (
  normalizedPhone: string,
  requestId: string,
  status: "delivered" | "delivery_unknown",
): Promise<"updated" | "already_claimed" | "superseded"> => {
  const retentionSeconds = getCustomerOtpRedisRetentionSeconds();
  const result = await runScript(
    MARK_OTP_DELIVERY_SCRIPT,
    `otp:${normalizedPhone}`,
    [requestId, status, String(retentionSeconds)],
  );
  const resultCode = Number(result);
  if (resultCode === 1) return "updated";
  if (resultCode === 2) return "already_claimed";
  return "superseded";
};

export const rollbackCustomerOtpSend = async (
  normalizedPhone: string,
  requestId: string,
): Promise<boolean> => {
  const result = await runScript(
    ROLLBACK_OTP_SEND_SCRIPT,
    `otp:${normalizedPhone}`,
    [requestId, String(getCustomerOtpRedisRetentionSeconds())],
  );
  return Number(result) === 1;
};

export const claimCustomerOtp = async (input: {
  normalizedPhone: string;
  otpHash: string;
  claimId: string;
  now?: number;
  maxAttempts: number;
  claimLeaseMs?: number;
}): Promise<ClaimOtpResult> => {
  const retentionSeconds = getCustomerOtpRedisRetentionSeconds();
  const result = resultArray(
    await runScript(
      CLAIM_OTP_SCRIPT,
      `otp:${input.normalizedPhone}`,
      [
        input.now === undefined ? "" : String(input.now),
        input.otpHash,
        input.claimId,
        String(input.maxAttempts),
        String(retentionSeconds),
        String(input.claimLeaseMs ?? getCustomerOtpClaimLeaseMs()),
      ],
    ),
  );

  switch (result[0]) {
    case "CLAIMED":
      return { status: "claimed", requestId: result[1] ?? "" };
    case "IN_PROGRESS":
      return { status: "already_claimed" };
    case "MISSING":
      return { status: "missing" };
    case "EXPIRED":
      return { status: "expired" };
    case "CONSUMED":
      return { status: "consumed" };
    case "MAX_ATTEMPTS":
      return { status: "max_attempts" };
    case "INVALID":
      return {
        status: "invalid",
        attempts: Number(result[1]) || 0,
        remainingAttempts: Number(result[2]) || 0,
      };
    default:
      throw new RedisOtpUnavailableError();
  }
};

export const renewCustomerOtpClaim = async (
  normalizedPhone: string,
  requestId: string,
  claimId: string,
  leaseMs = getCustomerOtpClaimLeaseMs(),
): Promise<boolean> => {
  const result = await runScript(
    RENEW_OTP_CLAIM_SCRIPT,
    `otp:${normalizedPhone}`,
    [
      requestId,
      claimId,
      String(leaseMs),
      String(getCustomerOtpRedisRetentionSeconds()),
    ],
  );
  return Number(result) === 1;
};

export const finalizeCustomerOtpClaim = async (
  normalizedPhone: string,
  requestId: string,
  claimId: string,
): Promise<boolean> => {
  const result = await runScript(
    FINALIZE_OTP_CLAIM_SCRIPT,
    `otp:${normalizedPhone}`,
    [
      requestId,
      claimId,
      String(getCustomerOtpRedisRetentionSeconds()),
    ],
  );
  return Number(result) === 1;
};

export const releaseCustomerOtpClaim = async (
  normalizedPhone: string,
  requestId: string,
  claimId: string,
): Promise<boolean> => {
  const result = await runScript(
    RELEASE_OTP_CLAIM_SCRIPT,
    `otp:${normalizedPhone}`,
    [
      requestId,
      claimId,
      String(getCustomerOtpRedisRetentionSeconds()),
    ],
  );
  return Number(result) === 1;
};
