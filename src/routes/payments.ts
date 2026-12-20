import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { paymentsController } from '../controllers/payments.js';
import { paymentSchema } from '../validators/schemas.js';

const router = Router();

router.get('/', asyncHandler(paymentsController.list));
router.get('/:id', asyncHandler(paymentsController.getById));
router.post('/', validate({ body: paymentSchema }), asyncHandler(paymentsController.create));
router.put('/:id', validate({ body: paymentSchema }), asyncHandler(paymentsController.update));
router.delete('/:id', asyncHandler(paymentsController.delete));

export default router;
