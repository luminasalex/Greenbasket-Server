import { Request, Response } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { sendSuccess, sendError } from '../lib/response.js';
import { carts } from '../db/collections.js';

/**
 * Stub controller for carts. No business logic yet.
 */
export const cartsController = {
  list: asyncHandler(async (_req: Request, res: Response) => {
    const items = await carts().find({}).toArray();
    sendSuccess(res, items, 'Carts retrieved');
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const item = await carts().findOne({ _id: id });
    if (!item) {
      return sendError(res, 'Cart not found', 404);
    }
    sendSuccess(res, item, 'Cart retrieved');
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
