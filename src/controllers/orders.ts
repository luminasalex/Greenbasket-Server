import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess, sendError } from '../lib/response.js';
import { orders } from '../db/collections.js';

/**
 * Stub controller for orders. No business logic yet.
 */
export const ordersController = {
  list: async (_req: Request, res: Response) => {
    const items = await orders().find({}).toArray();
    return sendSuccess(res, items, 'Orders retrieved');
  },

  getById: async (req: Request, res: Response) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return sendError(res, 'Invalid order ID format', 400);
    }
    const item = await orders().findOne({ _id: new ObjectId(id) });
    if (!item) {
      return sendError(res, 'Order not found', 404);
    }
    return sendSuccess(res, item, 'Order retrieved');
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
