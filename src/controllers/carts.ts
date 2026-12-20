import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess, sendError } from '../lib/response.js';
import { carts } from '../db/collections.js';

/**
 * Stub controller for carts. No business logic yet.
 */
export const cartsController = {
  list: async (_req: Request, res: Response) => {
    const items = await carts().find({}).toArray();
    return sendSuccess(res, items, 'Carts retrieved');
  },

  getById: async (req: Request, res: Response) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return sendError(res, 'Invalid cart ID format', 400);
    }
    const item = await carts().findOne({ _id: new ObjectId(id) });
    if (!item) {
      return sendError(res, 'Cart not found', 404);
    }
    return sendSuccess(res, item, 'Cart retrieved');
  },

  create: async (_req: Request, res: Response) => {
    return sendError(res, 'Not implemented', 501);
  },

  update: async (_req: Request, res: Response) => {
    return sendError(res, 'Not implemented', 501);
  },

  delete: async (_req: Request, res: Response) => {
    return sendError(res, 'Not implemented', 501);
  },
};
