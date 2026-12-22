import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess } from '../lib/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import {
  addItemToCart,
  clearCart,
  getUserCart,
  removeItemFromCart,
  updateItemQuantity,
} from '../services/cartService.js';

type AddToCartBody = {
  productId: ObjectId;
  quantity: number;
};

type UpdateCartItemBody = {
  quantity: number;
};

/**
 * Return the authenticated customer's profile ID.
 * The ID always comes from the verified session (via `requireCustomer`),
 * never from the request body or params.
 */
function customerProfileId(req: Request): ObjectId {
  const profile = (req as AuthenticatedRequest).profile;
  if (!profile || !profile._id) {
    throw new Error('Authenticated customer profile is missing');
  }
  return profile._id;
}

export function createCartsController(
  services: {
    addItemToCart?: typeof addItemToCart;
    clearCart?: typeof clearCart;
    getUserCart?: typeof getUserCart;
    removeItemFromCart?: typeof removeItemFromCart;
    updateItemQuantity?: typeof updateItemQuantity;
  } = {}
) {
  const {
    addItemToCart: add = addItemToCart,
    clearCart: clear = clearCart,
    getUserCart: getCart = getUserCart,
    removeItemFromCart: remove = removeItemFromCart,
    updateItemQuantity: update = updateItemQuantity,
  } = services;

  return {
    /** Get the authenticated customer's cart. */
    getCart: async (req: Request, res: Response): Promise<Response> => {
      const cart = await getCart(customerProfileId(req));
      return sendSuccess(res, cart ?? null, 'Cart retrieved');
    },

    /**
     * Add an item to the cart. The price is always read from the database;
     * client-supplied `priceAtAdd` (if any) is ignored by the service.
     */
    addItem: async (req: Request, res: Response): Promise<Response> => {
      const userId = customerProfileId(req);
      const { productId, quantity } = req.body as AddToCartBody;
      const { cart, item } = await add(userId, productId, quantity);
      return sendSuccess(res, { cart, item }, 'Item added to cart', 201);
    },

    /** Update a cart item's quantity (0 removes the item). */
    updateItem: async (req: Request, res: Response): Promise<Response> => {
      const userId = customerProfileId(req);
      const { itemId } = req.params as { itemId: string };
      const { quantity } = req.body as UpdateCartItemBody;
      const { cart, item } = await update(userId, itemId, quantity);
      return sendSuccess(res, { cart, item }, 'Cart item updated');
    },

    /** Remove a cart item. */
    removeItem: async (req: Request, res: Response): Promise<Response> => {
      const userId = customerProfileId(req);
      const { itemId } = req.params as { itemId: string };
      const cart = await remove(userId, itemId);
      return sendSuccess(res, cart ?? null, 'Cart item removed');
    },

    /** Clear the customer's entire cart. */
    clearCart: async (req: Request, res: Response): Promise<Response> => {
      const userId = customerProfileId(req);
      const cleared = await clear(userId);
      return sendSuccess(res, { cleared }, 'Cart cleared');
    },
  };
}

export const cartsController = createCartsController();
