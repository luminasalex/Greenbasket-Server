import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { productsController } from '../controllers/products.js';
import { productSchema } from '../validators/schemas.js';

const router = Router();

router.get('/', asyncHandler(productsController.list));
router.get('/:id', asyncHandler(productsController.getById));
router.post('/', validate({ body: productSchema }), asyncHandler(productsController.create));
router.put('/:id', validate({ body: productSchema }), asyncHandler(productsController.update));
router.delete('/:id', asyncHandler(productsController.delete));

export default router;
