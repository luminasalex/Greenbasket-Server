import { Request, Response } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { sendSuccess, sendError } from '../lib/response.js';
import { stores } from '../db/collections.js';

/**
 * Stub controller for stores. No business logic yet.
 */
export const storesController = {
  list: asyncHandler(async (_req: Request, res: Response) => {
    const items = await stores().find({}).toArray();
    sendSuccess(res, items, 'Stores retrieved');
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const item = await stores().findOne({ _id: id });
    if (!item) {
      return sendError(res, 'Store not found', 404);
    }
    sendSuccess(res, item, 'Store retrieved');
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
