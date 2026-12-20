import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { ordersController } from '../controllers/orders.js';
import { orderSchema } from '../validators/schemas.js';

const router = Router();

router.get('/', asyncHandler(ordersController.list));
router.get('/:id', asyncHandler(ordersController.getById));
router.post('/', validate({ body: orderSchema }), asyncHandler(ordersController.create));
router.put('/:id', validate({ body: orderSchema }), asyncHandler(ordersController.update));
router.delete('/:id', asyncHandler(ordersController.delete));

export default router;
