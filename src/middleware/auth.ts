import { NextFunction, Request, Response } from 'express';
import { asyncHandler } from './asyncHandler.js';
import { sendError } from '../lib/response.js';
import { getAuth } from '../auth/better-auth.js';
import { ImageUrl, Profile } from '../types/database.js';

export interface AuthenticatedRequest extends Request {
  user: {
    id: string;
    email: string;
    name: string;
    image?: ImageUrl | null;
    emailVerified: boolean;
    createdAt: Date;
    updatedAt: Date;
  };
  session: {
    id: string;
    userId: string;
    token: string;
    expiresAt: Date;
    createdAt: Date;
    updatedAt: Date;
    ipAddress?: string | null;
    userAgent?: string | null;
  };
  profile?: Profile;
}

/**
 * Verify the user's session using Better Auth.
 * Attaches `req.user` and `req.session` on success.
 * Rejects with HTTP 401 if no valid session exists.
 * Must be used before `requireRole` and `requireManagerApproval`.
 */
export function createAuthenticate(deps: { getAuth: typeof getAuth } = { getAuth }) {
  return asyncHandler(
    async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      const authInstance = deps.getAuth();

    // Convert Express IncomingHttpHeaders to a plain string record.
    const headers: Record<string, string> = {};
    for (const [key, value] of Object.entries(req.headers)) {
      if (value !== undefined) {
        headers[key] = Array.isArray(value) ? value.join(', ') : value;
      }
    }

    const result = await authInstance.api.getSession({ headers });

    if (!result || !result.session || !result.user) {
      sendError(res, 'Unauthorized', 401);
      return;
    }

    (req as AuthenticatedRequest).user = result.user;
    (req as AuthenticatedRequest).session = result.session;
    next();
  }
);
}

/**
 * Verify the user's session using Better Auth (default export for route wiring).
 * Attaches `req.user` and `req.session` on success.
 * Rejects with HTTP 401 if no valid session exists.
 */
export const authenticate = createAuthenticate();
