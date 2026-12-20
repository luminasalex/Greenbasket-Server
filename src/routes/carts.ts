import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { cartsController } from '../controllers/carts.js';
import { cartSchema } from '../validators/schemas.js';

const router = Router();

router.get('/', asyncHandler(cartsController.list));
router.get('/:id', asyncHandler(cartsController.getById));
router.post('/', validate({ body: cartSchema }), asyncHandler(cartsController.create));
router.put('/:id', validate({ body: cartSchema }), asyncHandler(cartsController.update));
router.delete('/:id', asyncHandler(cartsController.delete));

export default router;
