import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess, sendError } from '../lib/response.js';
import { stores } from '../db/collections.js';

/**
 * Stub controller for stores. No business logic yet.
 */
export const storesController = {
  list: async (_req: Request, res: Response) => {
    const items = await stores().find({}).toArray();
    return sendSuccess(res, items, 'Stores retrieved');
  },

  getById: async (req: Request, res: Response) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return sendError(res, 'Invalid store ID format', 400);
    }
    const item = await stores().findOne({ _id: new ObjectId(id) });
    if (!item) {
      return sendError(res, 'Store not found', 404);
    }
    return sendSuccess(res, item, 'Store retrieved');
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
