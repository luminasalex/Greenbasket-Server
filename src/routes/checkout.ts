import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireCustomer } from '../middleware/customerOnly.js';
import { checkoutController } from '../controllers/checkout.js';
import { checkoutSchema } from '../validators/schemas.js';

const router = Router();

/**
 * Checkout is customer-only. The user ID comes from the verified session;
 * the addressId is validated against the customer's saved addresses during
 * checkout; prices and stock are recalculated server-side.
 */
router.post(
  '/',
  ...requireCustomer,
  validate({ body: checkoutSchema }),
  asyncHandler(checkoutController.placeOrder)
);

export default router;
