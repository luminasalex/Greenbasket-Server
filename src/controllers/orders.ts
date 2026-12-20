import { Request, Response } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { sendSuccess, sendError } from '../lib/response.js';
import { orders } from '../db/collections.js';

/**
 * Stub controller for orders. No business logic yet.
 */
export const ordersController = {
  list: asyncHandler(async (_req: Request, res: Response) => {
    const items = await orders().find({}).toArray();
    sendSuccess(res, items, 'Orders retrieved');
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const item = await orders().findOne({ _id: id });
    if (!item) {
      return sendError(res, 'Order not found', 404);
    }
    sendSuccess(res, item, 'Order retrieved');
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
