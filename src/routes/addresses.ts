import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireCustomer } from '../middleware/customerOnly.js';
import { addressesController } from '../controllers/addresses.js';
import {
  addressCreateSchema,
  addressParamsSchema,
  addressUpdateSchema,
} from '../validators/schemas.js';

const router = Router();

/**
 * Address routes are customer-only: a customer sees and modifies only their
 * own addresses. Address ownership is enforced by `addressService` using the
 * session-derived user ID.
 */
router.get('/', ...requireCustomer, asyncHandler(addressesController.list));

router.post(
  '/',
  ...requireCustomer,
  validate({ body: addressCreateSchema }),
  asyncHandler(addressesController.create)
);

router.put(
  '/:id',
  ...requireCustomer,
  validate({ params: addressParamsSchema, body: addressUpdateSchema }),
  asyncHandler(addressesController.update)
);

router.delete(
  '/:id',
  ...requireCustomer,
  validate({ params: addressParamsSchema }),
  asyncHandler(addressesController.remove)
);

router.post(
  '/:id/default',
  ...requireCustomer,
  validate({ params: addressParamsSchema }),
  asyncHandler(addressesController.setDefault)
);

router.get(
  '/default',
  ...requireCustomer,
  asyncHandler(addressesController.getDefault)
);

export default router;
