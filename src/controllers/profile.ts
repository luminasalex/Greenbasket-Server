import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess } from '../lib/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { createProfileService, profileService } from '../services/profileService.js';
import { ServiceError } from '../services/serviceError.js';

type ProfileService = ReturnType<typeof createProfileService>;

function sessionProfileId(req: Request): ObjectId {
  const profile = (req as AuthenticatedRequest).profile;
  if (!profile?._id) {
    throw new ServiceError('Authenticated profile is missing', 401);
  }
  return profile._id;
}

export function createProfileController(services: Partial<ProfileService> = {}) {
  const {
    getProfile = profileService.getProfile,
    updateProfile = profileService.updateProfile,
  } = services;

  return {
    get: async (req: Request, res: Response): Promise<Response> =>
      sendSuccess(res, await getProfile(sessionProfileId(req)), 'Profile retrieved'),

    update: async (req: Request, res: Response): Promise<Response> =>
      sendSuccess(
        res,
        await updateProfile(sessionProfileId(req), req.body),
        'Profile updated'
      ),
  };
}

export const profileController = createProfileController();
