import type {
  NextFunction,
  Request,
  Response,
} from "express";

export interface RateLimitOptions {
  windowMs: number;
  max: number;
  message?: string;
  keyGenerator?: (req: Request) => string;
}

type Bucket = {
  timestamps: number[];
};

const getClientKey = (req: Request): string =>
  req.ip ||
  req.socket.remoteAddress ||
  "unknown";

const pruneStore = (
  store: Map<string, Bucket>,
  now: number,
  windowMs: number,
): void => {
  for (const [key, bucket] of store) {
    bucket.timestamps = bucket.timestamps.filter(
      (timestamp) =>
        now - timestamp < windowMs,
    );

    if (bucket.timestamps.length === 0) {
      store.delete(key);
    }
  }
};

class InMemoryRateLimiter {
  private readonly store =
    new Map<string, Bucket>();

  private readonly cleanupTimer: NodeJS.Timeout;

  constructor(
    private readonly options: RateLimitOptions,
  ) {
    this.cleanupTimer = setInterval(() => {
      pruneStore(
        this.store,
        Date.now(),
        this.options.windowMs,
      );
    }, Math.min(options.windowMs, 60_000));

    this.cleanupTimer.unref?.();
  }

  middleware = (
    req: Request,
    res: Response,
    next: NextFunction,
  ): void => {
    const now = Date.now();
    const key =
      this.options.keyGenerator?.(req) ??
      getClientKey(req);

    const bucket =
      this.store.get(key) ?? {
        timestamps: [],
      };

    bucket.timestamps = bucket.timestamps.filter(
      (timestamp) =>
        now - timestamp <
        this.options.windowMs,
    );

    if (
      bucket.timestamps.length >=
      this.options.max
    ) {
      const oldest =
        bucket.timestamps[0] ?? now;

      const retryAfterSeconds = Math.max(
        1,
        Math.ceil(
          (this.options.windowMs -
            (now - oldest)) /
            1000,
        ),
      );

      res.setHeader(
        "Retry-After",
        retryAfterSeconds.toString(),
      );
      res.setHeader(
        "RateLimit-Limit",
        this.options.max.toString(),
      );
      res.setHeader(
        "RateLimit-Remaining",
        "0",
      );

      res.status(429).json({
        success: false,
        message:
          this.options.message ??
          "Too many requests. Please try again later.",
      });

      return;
    }

    bucket.timestamps.push(now);
    this.store.set(key, bucket);

    const remaining = Math.max(
      0,
      this.options.max -
        bucket.timestamps.length,
    );

    res.setHeader(
      "RateLimit-Limit",
      this.options.max.toString(),
    );
    res.setHeader(
      "RateLimit-Remaining",
      remaining.toString(),
    );

    next();
  };
}

export const createRateLimiter = (
  options: RateLimitOptions,
) => new InMemoryRateLimiter(options).middleware;

const normalizePhoneForRateLimit = (
  phone: unknown,
): string => {
  if (typeof phone !== "string") {
    return "missing";
  }

  const digits = phone.replace(/\D/g, "");

  if (
    digits.length === 12 &&
    digits.startsWith("91")
  ) {
    return digits.slice(2);
  }

  return digits || "missing";
};

export const createCustomerOtpRateLimiter = (
  options: Omit<RateLimitOptions, "keyGenerator"> & {
    phoneMax?: number;
    phoneWindowMs?: number;
  },
) => {
  const ipLimiter = new InMemoryRateLimiter(
    options,
  );

  const phoneLimiter = new InMemoryRateLimiter({
    windowMs:
      options.phoneWindowMs ??
      options.windowMs,
    max:
      options.phoneMax ??
      options.max,
    message:
      "Too many OTP requests for this phone number. Please try again later.",
    keyGenerator: (req) =>
      normalizePhoneForRateLimit(
        req.body?.phone,
      ),
  });

  return (
    req: Request,
    res: Response,
    next: NextFunction,
  ): void => {
    let proceeded = false;

    const continueAfterIp = () => {
      if (proceeded) {
        return;
      }

      proceeded = true;
      phoneLimiter.middleware(
        req,
        res,
        next,
      );
    };

    ipLimiter.middleware(
      req,
      res,
      continueAfterIp,
    );
  };
};

