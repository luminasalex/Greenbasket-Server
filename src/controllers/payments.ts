import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess, sendError } from '../lib/response.js';
import { payments } from '../db/collections.js';

/**
 * Stub controller for payments. No business logic yet.
 */
export const paymentsController = {
  list: async (_req: Request, res: Response) => {
    const items = await payments().find({}).toArray();
    return sendSuccess(res, items, 'Payments retrieved');
  },

  getById: async (req: Request, res: Response) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return sendError(res, 'Invalid payment ID format', 400);
    }
    const item = await payments().findOne({ _id: new ObjectId(id) });
    if (!item) {
      return sendError(res, 'Payment not found', 404);
    }
    return sendSuccess(res, item, 'Payment retrieved');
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
