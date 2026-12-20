import { Request, Response } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { sendSuccess, sendError } from '../lib/response.js';
import { addresses } from '../db/collections.js';

/**
 * Stub controller for addresses. No business logic yet.
 */
export const addressesController = {
  list: asyncHandler(async (_req: Request, res: Response) => {
    const items = await addresses().find({}).toArray();
    sendSuccess(res, items, 'Addresses retrieved');
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const item = await addresses().findOne({ _id: id });
    if (!item) {
      return sendError(res, 'Address not found', 404);
    }
    sendSuccess(res, item, 'Address retrieved');
  }),

  create: asyncHandler(async (_req: Request, res: Response) => {
    sendError(res, 'Not implemented', 501);
  }),

  update: asyncHandler(async (_req: Request, res: Response) => {
    sendError(res, 'Not implemented', 501);
  }),

  delete: asyncHandler(async (_req: Request, res: Response) => {
    sendError(res, 'Not implemented', 501);
  }),
};
