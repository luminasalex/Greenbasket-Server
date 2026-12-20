import { Request, Response } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { sendSuccess, sendError } from '../lib/response.js';
import { categories } from '../db/collections.js';

/**
 * Stub controller for categories. No business logic yet.
 */
export const categoriesController = {
  list: asyncHandler(async (_req: Request, res: Response) => {
    const items = await categories().find({}).toArray();
    sendSuccess(res, items, 'Categories retrieved');
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const item = await categories().findOne({ _id: id });
    if (!item) {
      return sendError(res, 'Category not found', 404);
    }
    sendSuccess(res, item, 'Category retrieved');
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
