import { Request, Response } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { sendSuccess, sendError } from '../lib/response.js';
import { products } from '../db/collections.js';

/**
 * Stub controller for products. No business logic yet.
 */
export const productsController = {
  list: asyncHandler(async (_req: Request, res: Response) => {
    const items = await products().find({}).toArray();
    sendSuccess(res, items, 'Products retrieved');
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const item = await products().findOne({ _id: id });
    if (!item) {
      return sendError(res, 'Product not found', 404);
    }
    sendSuccess(res, item, 'Product retrieved');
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
