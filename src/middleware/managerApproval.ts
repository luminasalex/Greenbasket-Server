import { NextFunction, Request, Response } from 'express';
import { asyncHandler } from './asyncHandler.js';
import { sendError } from '../lib/response.js';
import { ProfileRepository } from '../db/repositories/profileRepository.js';
import { AuthenticatedRequest } from './auth.js';

/**
 * Store manager approval middleware.
 * Loads the user's profile from the `profiles` collection and requires
 * `role === 'store_manager'` and `isApproved === true`.
 * Rejects unapproved managers with HTTP 403.
 *
 * Must be used after `authenticate`.
 */
export const requireManagerApproval = asyncHandler(
  async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authReq = req as AuthenticatedRequest;

    if (!authReq.user) {
      sendError(res, 'Unauthorized', 401);
      return;
    }

    const profileRepository = new ProfileRepository();
    const profile = await profileRepository.findByBetterAuthId(authReq.user.id);

    if (!profile) {
      sendError(res, 'Forbidden', 403);
      return;
    }

    if (profile.role !== 'store_manager' || !profile.isApproved) {
      sendError(res, 'Forbidden', 403);
      return;
    }

    authReq.profile = profile;
    next();
  }
);
