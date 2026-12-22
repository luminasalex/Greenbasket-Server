import express from 'express';
import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireCustomer } from '../middleware/customerOnly.js';
import { paymentsController } from '../controllers/payments.js';
import { adminAuthorization } from './admin.js';
import {
  paymentAttemptLimiter,
  paymentVerificationLimiter,
} from '../middleware/paymentRateLimit.js';
import {
  orderParamsSchema,
  paymentSchema,
  sslCommerzInitiationSchema,
  sslCommerzVerificationSchema,
} from '../validators/schemas.js';

const router = Router();

router.use(express.json(), express.urlencoded({ extended: false }));

router.post(
  '/initiate',
  ...requireCustomer,
  paymentAttemptLimiter,
  validate({ body: sslCommerzInitiationSchema }),
  asyncHandler(paymentsController.initiate)
);
router.post(
  '/verify',
  ...requireCustomer,
  paymentVerificationLimiter,
  validate({ body: sslCommerzVerificationSchema }),
  asyncHandler(paymentsController.verify)
);

// Gateway callbacks are public by necessity; only validated sandbox transactions can change payment state.
router.post('/success', asyncHandler(paymentsController.success));
router.post('/fail', asyncHandler(paymentsController.failure));
router.post('/cancel', asyncHandler(paymentsController.cancellation));
router.post('/ipn', asyncHandler(paymentsController.ipn));

router.post(
  '/orders/:id/retry',
  ...requireCustomer,
  paymentAttemptLimiter,
  validate({ params: orderParamsSchema }),
  asyncHandler(paymentsController.retry)
);
router.get('/', ...adminAuthorization, asyncHandler(paymentsController.list));
router.get('/:id', ...adminAuthorization, asyncHandler(paymentsController.getById));
router.post(
  '/',
  ...adminAuthorization,
  validate({ body: paymentSchema }),
  asyncHandler(paymentsController.create)
);
router.put(
  '/:id',
  ...adminAuthorization,
  validate({ body: paymentSchema }),
  asyncHandler(paymentsController.update)
);
router.delete('/:id', ...adminAuthorization, asyncHandler(paymentsController.delete));

export default router;
