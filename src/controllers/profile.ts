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

  const requestedIds = [
    ...Object.values(req.params ?? {}),
    ...Object.entries(req.query ?? {})
      .filter(([key]) => ['id', 'profileId', 'userId'].includes(key))
      .map(([, value]) => (typeof value === 'string' ? value : Array.isArray(value) ? value[0] : undefined))
      .filter((value): value is string => typeof value === 'string'),
  ];
  if (
    requestedIds.some((requestedId) => {
      if (!ObjectId.isValid(requestedId)) return true;
      return new ObjectId(requestedId).toHexString() !== profile._id!.toHexString();
    })
  ) {
    throw new ServiceError('Profile access denied', 403);
  }

  return profile._id;
}

function rejectClientIdentityFields(body: unknown): void {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return;
  const record = body as Record<string, unknown>;
  if (
    ['id', 'userId', 'profileId', 'betterAuthId'].some(
      (key) => Object.prototype.hasOwnProperty.call(record, key)
    )
  ) {
    throw new ServiceError('Profile identity cannot be supplied by the client', 403);
  }
}

export function createProfileController(services: Partial<ProfileService> = {}) {
  const {
    getProfile = profileService.getProfile,
    updateProfile = profileService.updateProfile,
  } = services;

  return {
    get: async (req: Request, res: Response): Promise<Response> =>
      sendSuccess(res, await getProfile(sessionProfileId(req)), 'Profile retrieved'),

    update: async (req: Request, res: Response): Promise<Response> => {
      rejectClientIdentityFields(req.body);
      return sendSuccess(
        res,
        await updateProfile(sessionProfileId(req), req.body),
        'Profile updated'
      );
    },
  };
}

export const profileController = createProfileController();
