import { gzip } from "node:zlib";
import type { Request, Response, NextFunction } from "express";

/** Compresses complete JSON/text responses without buffering streamed/SSE responses. */
export const compressResponses = (req: Request, res: Response, next: NextFunction) => {
  const acceptsGzip = /(?:^|,)\s*gzip(?:\s*;|\s*,|$)/i.test(String(req.headers["accept-encoding"] ?? ""));
  if (!acceptsGzip || req.method === "HEAD") {
    next();
    return;
  }

  const originalEnd = res.end.bind(res);
  const originalWrite = res.write.bind(res);
  let streamed = false;
  (res as any).write = (...args: any[]) => {
    streamed = true;
    return (originalWrite as any)(...args);
  };

  (res as any).end = (chunk?: any, encodingOrCallback?: any, callback?: any) => {
    const callbackFn = typeof encodingOrCallback === "function" ? encodingOrCallback : callback;
    const encoding = typeof encodingOrCallback === "string" ? encodingOrCallback : undefined;
    const contentType = String(res.getHeader("Content-Type") ?? "").toLowerCase();
    const eligibleType = contentType.startsWith("application/json") || contentType.includes("+json") || contentType.startsWith("text/");
    const isEventStream = contentType.includes("text/event-stream");
    const alreadyEncoded = Boolean(res.getHeader("Content-Encoding"));
    const status = res.statusCode;

    if (streamed || isEventStream || !eligibleType || alreadyEncoded || status === 204 || status === 304 || chunk == null) {
      return (originalEnd as any)(chunk, encodingOrCallback, callback);
    }

    let body: Buffer;
    try {
      body = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), encoding as BufferEncoding | undefined);
    } catch {
      return (originalEnd as any)(chunk, encodingOrCallback, callback);
    }
    if (body.length < 512) return (originalEnd as any)(chunk, encodingOrCallback, callback);

    gzip(body, { level: 6 }, (error: Error | null, compressed: Buffer) => {
      if (error) {
        (originalEnd as any)(chunk, encodingOrCallback, callback);
        return;
      }
      res.removeHeader("Content-Length");
      res.setHeader("Content-Encoding", "gzip");
      res.vary("Accept-Encoding");
      (originalEnd as any)(compressed, callbackFn);
    });
    return res;
  };
  next();
};
