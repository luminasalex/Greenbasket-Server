import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireCustomer } from '../middleware/customerOnly.js';
import { cartsController } from '../controllers/carts.js';
import {
  addToCartSchema,
  cartItemParamsSchema,
  updateCartItemSchema,
} from '../validators/schemas.js';

const router = Router();

/**
 * Cart routes are customer-only. The user ID always comes from the
 * verified Better Auth session; client-provided user IDs are never trusted.
 */
router.get('/', ...requireCustomer, asyncHandler(cartsController.getCart));

router.post(
  '/',
  ...requireCustomer,
  validate({ body: addToCartSchema }),
  asyncHandler(cartsController.addItem)
);

router.put(
  '/:itemId',
  ...requireCustomer,
  validate({ params: cartItemParamsSchema, body: updateCartItemSchema }),
  asyncHandler(cartsController.updateItem)
);

router.delete(
  '/:itemId',
  ...requireCustomer,
  validate({ params: cartItemParamsSchema }),
  asyncHandler(cartsController.removeItem)
);

router.delete('/', ...requireCustomer, asyncHandler(cartsController.clearCart));

export default router;
