import { Request, Response } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { sendSuccess, sendError } from '../lib/response.js';
import { payments } from '../db/collections.js';

/**
 * Stub controller for payments. No business logic yet.
 */
export const paymentsController = {
  list: asyncHandler(async (_req: Request, res: Response) => {
    const items = await payments().find({}).toArray();
    sendSuccess(res, items, 'Payments retrieved');
  }),

  getById: asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const item = await payments().findOne({ _id: id });
    if (!item) {
      return sendError(res, 'Payment not found', 404);
    }
    sendSuccess(res, item, 'Payment retrieved');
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
