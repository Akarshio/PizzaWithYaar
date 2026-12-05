import { createClient } from "@redis/client";

export class RedisOtpUnavailableError extends Error {
  constructor() {
    super("OTP service is temporarily unavailable. Please try again shortly.");
    this.name = "RedisOtpUnavailableError";
  }
}

type RedisClient = ReturnType<typeof createClient>;

let redisClient: RedisClient | null = null;
let connectionAttempt: Promise<void> | null = null;
let configuredUrl: string | null = null;

const createRedisClient = (url: string): RedisClient => {
  let client: RedisClient;
  try {
    client = createClient({
      url,
      socket: {
        connectTimeout: 5_000,
        reconnectStrategy: (retries: number) =>
          Math.min(250 * Math.max(1, retries), 5_000),
      },
      // Never queue OTP operations locally while Redis is disconnected.
      disableOfflineQueue: true,
    });
  } catch {
    throw new RedisOtpUnavailableError();
  }

  // Never print Redis error messages: connection errors can contain the URL.
  client.on("error", (error: Error) => {
    console.error(
      "[Redis] OTP store connection error:",
      error?.name || "RedisClientError",
    );
  });

  return client;
};

const waitForPromise = (
  promise: Promise<void>,
  timeoutMs = 5_000,
): Promise<void> =>
  new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      reject(new RedisOtpUnavailableError());
    }, timeoutMs);

    promise.then(
      () => {
        clearTimeout(timeout);
        resolve();
      },
      () => {
        clearTimeout(timeout);
        reject(new RedisOtpUnavailableError());
      },
    );
  });

const waitForReady = (
  client: RedisClient,
  timeoutMs = 5_000,
): Promise<void> =>
  new Promise((resolve, reject) => {
    if (client.isReady) {
      resolve();
      return;
    }

    const cleanup = () => {
      clearTimeout(timeout);
      client.off("ready", onReady);
      client.off("end", onEnd);
    };
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onEnd = () => {
      cleanup();
      reject(new RedisOtpUnavailableError());
    };
    const timeout = setTimeout(() => {
      cleanup();
      reject(new RedisOtpUnavailableError());
    }, timeoutMs);

    client.once("ready", onReady);
    client.once("end", onEnd);
  });

/**
 * Returns one process-wide Redis client. node-redis automatically applies TLS
 * for rediss:// URLs and reconnects with the bounded backoff above.
 */
export const getRedisClient = async (): Promise<RedisClient> => {
  const url = process.env.REDIS_URL?.trim();

  if (!url) {
    throw new RedisOtpUnavailableError();
  }

  if (!redisClient || configuredUrl !== url) {
    if (redisClient) {
      try {
        redisClient.destroy();
      } catch {
        // Replacing a stale client must not expose connection details.
      }
    }

    redisClient = createRedisClient(url);
    configuredUrl = url;
    connectionAttempt = null;
  }

  const client = redisClient;

  try {
    if (!client.isReady && !client.isOpen) {
      if (!connectionAttempt) {
        connectionAttempt = client
          .connect()
          .then(() => undefined)
          .finally(() => {
            connectionAttempt = null;
          });
      }

      await waitForPromise(connectionAttempt);
    } else if (!client.isReady) {
      // The socket is open but node-redis is reconnecting in the background.
      await waitForReady(client);
    }
  } catch {
    throw new RedisOtpUnavailableError();
  }

  if (!client.isReady) {
    throw new RedisOtpUnavailableError();
  }

  return client;
};
