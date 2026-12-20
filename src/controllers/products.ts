import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess, sendError } from '../lib/response.js';
import { products } from '../db/collections.js';

/**
 * Stub controller for products. No business logic yet.
 */
export const productsController = {
  list: async (_req: Request, res: Response) => {
    const items = await products().find({}).toArray();
    return sendSuccess(res, items, 'Products retrieved');
  },

  getById: async (req: Request, res: Response) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return sendError(res, 'Invalid product ID format', 400);
    }
    const item = await products().findOne({ _id: new ObjectId(id) });
    if (!item) {
      return sendError(res, 'Product not found', 404);
    }
    return sendSuccess(res, item, 'Product retrieved');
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
