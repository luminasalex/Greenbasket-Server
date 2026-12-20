import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess, sendError } from '../lib/response.js';
import { addresses } from '../db/collections.js';

/**
 * Stub controller for addresses. No business logic yet.
 */
export const addressesController = {
  list: async (_req: Request, res: Response) => {
    const items = await addresses().find({}).toArray();
    return sendSuccess(res, items, 'Addresses retrieved');
  },

  getById: async (req: Request, res: Response) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return sendError(res, 'Invalid address ID format', 400);
    }
    const item = await addresses().findOne({ _id: new ObjectId(id) });
    if (!item) {
      return sendError(res, 'Address not found', 404);
    }
    return sendSuccess(res, item, 'Address retrieved');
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
