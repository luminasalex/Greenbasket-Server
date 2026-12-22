import { NextFunction, Request, Response } from 'express';
import { asyncHandler } from './asyncHandler.js';
import { sendError } from '../lib/response.js';
import { ProfileRepository } from '../db/repositories/profileRepository.js';
import { StoreRepository } from '../db/repositories/storeRepository.js';
import { AuthenticatedRequest } from './auth.js';

export function createManagerApproval(
  dependencies: {
    profileRepository?: Pick<ProfileRepository, 'findByBetterAuthId' | 'assignStoreIfMissing'>;
    storeRepository?: Pick<
      StoreRepository,
      'findActiveByOwnerId' | 'findByOwnerId' | 'findOrCreateDefaultForOwner'
    >;
  } = {}
) {
  return asyncHandler(async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const authReq = req as AuthenticatedRequest;

    if (!authReq.user) {
      sendError(res, 'Unauthorized', 401);
      return;
    }

    const profileRepository = dependencies.profileRepository ?? new ProfileRepository();
    const storeRepository = dependencies.storeRepository ?? new StoreRepository();
    let profile = await profileRepository.findByBetterAuthId(authReq.user.id);

    if (!profile) {
      sendError(res, 'Forbidden', 403);
      return;
    }

    if (profile.role !== 'store_manager' || !profile.isApproved) {
      sendError(res, 'Forbidden', 403);
      return;
    }

    if (profile.isActive && !profile.storeId && profile._id) {
      let ownedStore = await storeRepository.findActiveByOwnerId(profile._id);
      if (!ownedStore && !(await storeRepository.findByOwnerId(profile._id))) {
        ownedStore = await storeRepository.findOrCreateDefaultForOwner(profile._id, profile.name);
      }

      if (ownedStore?._id && ownedStore.isActive) {
        profile =
          (await profileRepository.assignStoreIfMissing(profile._id, ownedStore._id)) ?? profile;
      }
    }

    authReq.profile = profile;
    next();
  });
}

/**
 * Store manager approval middleware.
 * Loads the user's profile from the `profiles` collection and requires
 * `role === 'store_manager'` and `isApproved === true`.
 * Rejects unapproved managers with HTTP 403.
 *
 * Must be used after `authenticate`.
 */
export const requireManagerApproval = createManagerApproval();
