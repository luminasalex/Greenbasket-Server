import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess, sendError } from '../lib/response.js';
import { categories } from '../db/collections.js';
import { FIXED_CATEGORIES } from '../config/fixedCategories.js';

/**
 * Stub controller for categories. No business logic yet.
 */
export const categoriesController = {
  list: async (_req: Request, res: Response) => {
    return sendSuccess(res, FIXED_CATEGORIES, 'Fixed categories retrieved');
  },

  getById: async (req: Request, res: Response) => {
    const { id } = req.params;
    if (!ObjectId.isValid(id)) {
      return sendError(res, 'Invalid category ID format', 400);
    }
    const item = await categories().findOne({ _id: new ObjectId(id) });
    if (!item) {
      return sendError(res, 'Category not found', 404);
    }
    return sendSuccess(res, item, 'Category retrieved');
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
