import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { requestContext } from './request-context';

/**
 * Attaches a stable correlation identifier (`X-Request-Id`) to every HTTP request and response,
 * and exposes it through AsyncLocalStorage so audit entries record it automatically.
 */
export function requestIdMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incoming = req.headers['x-request-id'];
  const requestId =
    typeof incoming === 'string' && incoming.trim().length > 0 && incoming.trim().length <= 128
      ? incoming.trim()
      : `req_${randomUUID()}`;
  req.headers['x-request-id'] = requestId;
  res.setHeader('X-Request-Id', requestId);
  requestContext.run({ requestId }, () => next());
}

interface RateBucket {
  count: number;
  resetAt: number;
}

/**
 * Sliding-window HTTP rate limiter to mitigate brute-force login, callback flooding,
 * and excessive API polling. For multi-replica production deployments, back this
 * boundary with Valkey-backed rate limiting at the ingress or API gateway layer.
 */
export function createRateLimitMiddleware(options: {
  windowMs?: number;
  maxRequests?: number;
  authMaxRequests?: number;
} = {}) {
  const windowMs = options.windowMs ?? 60_000;
  const maxRequests = options.maxRequests ?? 240;
  const authMaxRequests = options.authMaxRequests ?? 30;
  const buckets = new Map<string, RateBucket>();

  let lastPruneAt = Date.now();
  const pruneBuckets = (now: number) => {
    for (const [k, v] of buckets) {
      if (v.resetAt <= now) {
        buckets.delete(k);
      }
    }
    lastPruneAt = now;
  };

  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    // Periodically clear expired buckets to keep memory bounded
    if (buckets.size > 5000 || now - lastPruneAt >= windowMs) {
      pruneBuckets(now);
    }

    const isAuthRoute = req.path.startsWith('/api/v1/auth/login') || req.path.startsWith('/api/v1/auth/register');
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${isAuthRoute ? 'auth' : 'api'}:${ip}`;
    const limit = isAuthRoute ? authMaxRequests : maxRequests;

    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }

    bucket.count += 1;
    res.setHeader('X-RateLimit-Limit', String(limit));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, limit - bucket.count)));

    if (bucket.count > limit) {
      res.status(429).json({
        statusCode: 429,
        code: 'RATE_LIMIT_EXCEEDED',
        message: 'Too many requests. Please wait before retrying.',
        requestId: req.headers['x-request-id'],
        timestamp: new Date().toISOString(),
      });
      return;
    }

    next();
  };
}
