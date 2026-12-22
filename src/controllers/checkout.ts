import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess } from '../lib/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { executeCheckout } from '../services/checkoutService.js';

type CheckoutBody = {
  paymentProvider: 'sslcommerz' | 'cod';
  addressId: ObjectId;
};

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

export function createCheckoutController(
  services: {
    executeCheckout?: typeof executeCheckout;
  } = {}
) {
  const { executeCheckout: checkout = executeCheckout } = services;

  return {
    /**
     * Place an order from the customer's cart.
     * - The addressId is validated against the customer's saved addresses in
     *   `checkoutService.executeCheckout` (customer-owned address ownership).
     * - Prices and stock are recalculated from the database inside a
     *   ClientSession transaction; client prices are never trusted.
     * - Supports COD and SSLCommerz, with multi-store order splitting.
     */
    placeOrder: async (req: Request, res: Response): Promise<Response> => {
      const userId = customerProfileId(req);
      const { paymentProvider, addressId } = req.body as CheckoutBody;
      const { orders: createdOrders } = await checkout(userId, {
        paymentProvider,
        addressId,
      });
      return sendSuccess(res, { orders: createdOrders }, 'Order placed', 201);
    },
  };
}

export const checkoutController = createCheckoutController();
