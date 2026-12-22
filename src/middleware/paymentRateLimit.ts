import rateLimit from 'express-rate-limit';
import type { AuthenticatedRequest } from './auth.js';

interface PaymentRateLimitOptions {
  windowMs: number;
  limit: number;
  errorMessage: string;
}

export function getPaymentRateLimitKey(
  customerProfileId: string | undefined,
  ipAddress: string | undefined
): string {
  if (customerProfileId) {
    return `customer:${customerProfileId}`;
  }
  return `ip:${ipAddress ?? 'unknown'}`;
}

export function createPaymentRateLimiter({
  windowMs,
  limit,
  errorMessage,
}: PaymentRateLimitOptions) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: true,
    legacyHeaders: false,
    keyGenerator: (req) =>
      getPaymentRateLimitKey(
        (req as AuthenticatedRequest).profile?._id?.toHexString(),
        req.ip ?? req.socket.remoteAddress
      ),
    message: {
      success: false,
      error: errorMessage,
    },
  });
}

export const paymentAttemptLimiter = createPaymentRateLimiter({
  windowMs: 15 * 60 * 1_000,
  limit: 10,
  errorMessage: 'Too many payment attempts. Please try again later.',
});

export const paymentVerificationLimiter = createPaymentRateLimiter({
  windowMs: 60 * 1_000,
  limit: 10,
  errorMessage: 'Too many payment verification requests. Please try again shortly.',
});
