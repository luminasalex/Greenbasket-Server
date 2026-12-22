import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess, sendError } from '../lib/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { cancelOrder, getOrderById, getOrdersByUser } from '../services/orderService.js';

/**
 * Return the authenticated customer's profile ID.
 * Always derived from the verified session; never from the client.
 */
function customerProfileId(req: Request): ObjectId {
  const profile = (req as AuthenticatedRequest).profile;
  if (!profile || !profile._id) {
    throw new Error('Authenticated customer profile is missing');
  }
  return profile._id;
}

export function createOrdersController(
  services: {
    cancelOrder?: typeof cancelOrder;
    getOrderById?: typeof getOrderById;
    getOrdersByUser?: typeof getOrdersByUser;
  } = {}
) {
  const {
    cancelOrder: cancel = cancelOrder,
    getOrderById: getById = getOrderById,
    getOrdersByUser: listByUser = getOrdersByUser,
  } = services;

  return {
    /** Get the authenticated customer's order history. */
    listOrders: async (req: Request, res: Response): Promise<Response> => {
      const items = await listByUser(customerProfileId(req));
      return sendSuccess(res, items, 'Orders retrieved');
    },

    /** Get a single order belonging to the authenticated customer. */
    getOrder: async (req: Request, res: Response): Promise<Response> => {
      const { id } = req.params as { id: string };
      const order = await getById(customerProfileId(req), id);
      if (!order) {
        return sendError(res, 'Order not found', 404);
      }
      return sendSuccess(res, order, 'Order retrieved');
    },

    /** Cancel an eligible order (pending/confirmed, not yet paid). */
    cancelOrder: async (req: Request, res: Response): Promise<Response> => {
      const { id } = req.params as { id: string };
      const result = await cancel(id, customerProfileId(req));
      return sendSuccess(res, result, 'Order cancelled');
    },
  };
}

export const ordersController = createOrdersController();
