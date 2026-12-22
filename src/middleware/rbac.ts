import { NextFunction, Request, Response } from 'express';
import { asyncHandler } from './asyncHandler.js';
import { sendError } from '../lib/response.js';
import { ProfileRepository } from '../db/repositories/profileRepository.js';
import { AuthenticatedRequest } from './auth.js';

type Role = 'customer' | 'store_manager' | 'admin';

/**
 * Role-based access control middleware.
 * Loads the user's profile from the `profiles` collection and requires
 * the profile's role to be one of the specified roles.
 * Returns HTTP 403 for unauthorized roles.
 *
 * Must be used after `authenticate`.
 *
 * @param roles - Allowed roles (customer, store_manager, admin)
 * @param deps - Dependency injection (used by tests)
 */
export function createRequireRole(
  roles: Role[],
  deps: { profileRepository?: ProfileRepository } = {}
) {
  return asyncHandler(async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authReq = req as AuthenticatedRequest;

    if (!authReq.user) {
      sendError(res, 'Unauthorized', 401);
      return;
    }

    const profileRepository = deps.profileRepository ?? new ProfileRepository();
    const profile = await profileRepository.findByBetterAuthId(authReq.user.id);

    if (!profile) {
      sendError(res, 'Forbidden', 403);
      return;
    }

    if (!roles.includes(profile.role)) {
      sendError(res, 'Forbidden', 403);
      return;
    }

    authReq.profile = profile;
    next();
  });
}

export function requireRole(...roles: Role[]) {
  return createRequireRole(roles);
}
