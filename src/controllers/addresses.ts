import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess } from '../lib/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import {
  createAddress,
  deleteAddress,
  getDefaultAddress,
  getUserAddresses,
  setDefaultAddress,
  updateAddress,
} from '../services/addressService.js';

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

export function createAddressesController(
  services: {
    createAddress?: typeof createAddress;
    deleteAddress?: typeof deleteAddress;
    getDefaultAddress?: typeof getDefaultAddress;
    getUserAddresses?: typeof getUserAddresses;
    setDefaultAddress?: typeof setDefaultAddress;
    updateAddress?: typeof updateAddress;
  } = {}
) {
  const {
    createAddress: create = createAddress,
    deleteAddress: remove = deleteAddress,
    getDefaultAddress: getDefault = getDefaultAddress,
    getUserAddresses: list = getUserAddresses,
    setDefaultAddress: setDefault = setDefaultAddress,
    updateAddress: update = updateAddress,
  } = services;

  return {
    /** List the authenticated customer's saved addresses. */
    list: async (req: Request, res: Response): Promise<Response> => {
      const items = await list(customerProfileId(req));
      return sendSuccess(res, items, 'Addresses retrieved');
    },

    /** Create a new address for the authenticated customer. */
    create: async (req: Request, res: Response): Promise<Response> => {
      const userId = customerProfileId(req);
      const address = await create(userId, req.body as Record<string, unknown>);
      return sendSuccess(res, address, 'Address created', 201);
    },

    /** Update one of the customer's own addresses (ownership enforced by the service). */
    update: async (req: Request, res: Response): Promise<Response> => {
      const userId = customerProfileId(req);
      const { id } = req.params as { id: string };
      const address = await update(userId, id, req.body as Record<string, unknown>);
      return sendSuccess(res, address, 'Address updated');
    },

    /** Delete one of the customer's own addresses (ownership enforced by the service). */
    remove: async (req: Request, res: Response): Promise<Response> => {
      const userId = customerProfileId(req);
      const { id } = req.params as { id: string };
      await remove(userId, id);
      return sendSuccess(res, { success: true }, 'Address deleted');
    },

    /** Set one of the customer's saved addresses as the default. */
    setDefault: async (req: Request, res: Response): Promise<Response> => {
      const userId = customerProfileId(req);
      const { id } = req.params as { id: string };
      const address = await setDefault(userId, id);
      return sendSuccess(res, address, 'Default address updated');
    },

    /** Get the customer's default address. */
    getDefault: async (req: Request, res: Response): Promise<Response> => {
      const address = await getDefault(customerProfileId(req));
      return sendSuccess(res, address ?? null, 'Default address retrieved');
    },
  };
}

export const addressesController = createAddressesController();
