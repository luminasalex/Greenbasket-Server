import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess } from '../lib/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { getCustomerProfile, updateCustomerProfile } from '../services/customerService.js';

/**
 * Return the authenticated customer's profile ID.
 * Always derived from the verified session; never from the client.
 */
function customerProfileId(req: Request): ObjectId {
  const profile = (req as AuthenticatedRequest).profile;
  if (!profile || !profile._id) {
    throw new Error('Authenticated customer profile is missing');
  }
  return profile._id;
}

export function createCustomerController(
  services: {
    getCustomerProfile?: typeof getCustomerProfile;
    updateCustomerProfile?: typeof updateCustomerProfile;
  } = {}
) {
  const {
    getCustomerProfile: getProfile = getCustomerProfile,
    updateCustomerProfile: updateProfile = updateCustomerProfile,
  } = services;

  return {
    /** Read the authenticated customer's own profile. */
    getProfile: async (req: Request, res: Response): Promise<Response> => {
      const profile = await getProfile(customerProfileId(req));
      return sendSuccess(res, profile, 'Profile retrieved');
    },

    /**
     * Update the authenticated customer's own profile.
     * Only name, phone, and image (HTTP(S) URL only) may be changed;
     * role, approval, and ownership fields are protected by the service.
     */
    updateProfile: async (req: Request, res: Response): Promise<Response> => {
      const userId = customerProfileId(req);
      const profile = await updateProfile(userId, req.body as Record<string, unknown>);
      return sendSuccess(res, profile, 'Profile updated');
    },
  };
}

export const customerController = createCustomerController();
