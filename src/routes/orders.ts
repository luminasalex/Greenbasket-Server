import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireCustomer } from '../middleware/customerOnly.js';
import { ordersController } from '../controllers/orders.js';
import { orderParamsSchema } from '../validators/schemas.js';

const router = Router();

/**
 * Order routes are customer-only: a customer sees only their own orders.
 * The user ID always comes from the verified Better Auth session.
 */
router.get('/', ...requireCustomer, asyncHandler(ordersController.listOrders));

router.get(
  '/:id',
  ...requireCustomer,
  validate({ params: orderParamsSchema }),
  asyncHandler(ordersController.getOrder)
);

router.post(
  '/:id/cancel',
  ...requireCustomer,
  validate({ params: orderParamsSchema }),
  asyncHandler(ordersController.cancelOrder)
);

export default router;
