import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess } from '../lib/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { createManagerOrderService, managerOrderService } from '../services/managerOrderService.js';
import { ServiceError } from '../services/serviceError.js';
import {
  managerOrderListQuerySchema,
  managerOrderStatusBodySchema,
  orderParamsSchema,
} from '../validators/schemas.js';

type ManagerOrderService = ReturnType<typeof createManagerOrderService>;

function sessionManagerId(req: Request): ObjectId {
  const profile = (req as AuthenticatedRequest).profile;
  if (!profile?._id) {
    throw new ServiceError('Authenticated store manager profile is missing', 401);
  }
  if (profile.role !== 'store_manager' || !profile.isActive || !profile.isApproved) {
    throw new ServiceError('Approved active store manager profile required', 403);
  }
  return profile._id;
}

export function createManagerOrdersController(services: Partial<ManagerOrderService> = {}) {
  const {
    listOrders = managerOrderService.listOrders,
    getOrder = managerOrderService.getOrder,
    updateStatus = managerOrderService.updateStatus,
  } = services;

  return {
    list: async (req: Request, res: Response): Promise<Response> => {
      const result = await listOrders(
        sessionManagerId(req),
        managerOrderListQuerySchema.parse(req.query)
      );
      return sendSuccess(res, result, 'Store orders retrieved');
    },

    get: async (req: Request, res: Response): Promise<Response> => {
      const { id } = orderParamsSchema.parse(req.params);
      const order = await getOrder(sessionManagerId(req), id);
      return sendSuccess(res, order, 'Store order retrieved');
    },

    updateStatus: async (req: Request, res: Response): Promise<Response> => {
      const { id } = orderParamsSchema.parse(req.params);
      const { status } = managerOrderStatusBodySchema.parse(req.body);
      const order = await updateStatus(sessionManagerId(req), id, status);
      return sendSuccess(res, order, 'Store order status updated');
    },
  };
}

export const managerOrdersController = createManagerOrdersController();
