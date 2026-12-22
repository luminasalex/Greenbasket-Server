import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess, sendError } from '../lib/response.js';
import { payments } from '../db/collections.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { retryPayment } from '../services/paymentService.js';

function customerProfileId(req: Request): ObjectId {
  const profile = (req as AuthenticatedRequest).profile;
  if (!profile?._id) {
    throw new Error('Authenticated customer profile is missing');
  }
  return profile._id;
}

export function createPaymentsController(services: { retryPayment?: typeof retryPayment } = {}) {
  const retryOrderPayment = services.retryPayment ?? retryPayment;

  return {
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

    retry: async (req: Request, res: Response) => {
      const attempt = await retryOrderPayment(req.params.id, customerProfileId(req));
      return sendSuccess(res, attempt, 'Payment retry created', 201);
    },
  };
}

export const paymentsController = createPaymentsController();
