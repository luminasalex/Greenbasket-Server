import { Router } from 'express';
import { managerProductsController } from '../controllers/managerProducts.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticate } from '../middleware/auth.js';
import { requireManagerApproval } from '../middleware/managerApproval.js';
import { validate } from '../middleware/validate.js';
import {
  managerProductCreateSchema,
  managerProductIdParamsSchema,
  managerProductListQuerySchema,
  managerProductUpdateSchema,
  managerStockAdjustmentSchema,
} from '../validators/schemas.js';

const router = Router();
export const approvedManagerAuthorization = [authenticate, requireManagerApproval] as const;

router.get(
  '/products',
  ...approvedManagerAuthorization,
  validate({ query: managerProductListQuerySchema }),
  asyncHandler(managerProductsController.list)
);
router.post(
  '/products',
  ...approvedManagerAuthorization,
  validate({ body: managerProductCreateSchema }),
  asyncHandler(managerProductsController.create)
);
router.put(
  '/products/:id',
  ...approvedManagerAuthorization,
  validate({ params: managerProductIdParamsSchema, body: managerProductUpdateSchema }),
  asyncHandler(managerProductsController.update)
);
router.delete(
  '/products/:id',
  ...approvedManagerAuthorization,
  validate({ params: managerProductIdParamsSchema }),
  asyncHandler(managerProductsController.remove)
);
router.patch(
  '/products/:id/stock',
  ...approvedManagerAuthorization,
  validate({ params: managerProductIdParamsSchema, body: managerStockAdjustmentSchema }),
  asyncHandler(managerProductsController.adjustStock)
);

export default router;
