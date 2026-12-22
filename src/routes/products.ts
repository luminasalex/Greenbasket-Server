import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { productsController } from '../controllers/products.js';
import { productSearchQuerySchema, productSlugParamsSchema } from '../validators/schemas.js';

const router = Router();

/**
 * Public product catalog: search, filter, sort, paginate.
 * No authentication required.
 */
router.get(
  '/',
  validate({ query: productSearchQuerySchema }),
  asyncHandler(productsController.list)
);

/**
 * Public product detail by slug.
 */
router.get(
  '/:slug',
  validate({ params: productSlugParamsSchema }),
  asyncHandler(productsController.getBySlug)
);

export default router;
