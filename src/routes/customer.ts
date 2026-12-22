import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireCustomer } from '../middleware/customerOnly.js';
import { customerController } from '../controllers/customer.js';
import { customerProfileUpdateSchema } from '../validators/schemas.js';

const router = Router();

/**
 * Customer profile routes are customer-only: a customer reads and updates
 * only their own profile. The user ID comes from the verified session.
 */
router.get(
  '/profile',
  ...requireCustomer,
  asyncHandler(customerController.getProfile)
);

router.put(
  '/profile',
  ...requireCustomer,
  validate({ body: customerProfileUpdateSchema }),
  asyncHandler(customerController.updateProfile)
);

export default router;
