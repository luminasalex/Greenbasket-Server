import { Router } from 'express';
import { managerOrdersController } from '../controllers/managerOrders.js';
import { managerProductsController } from '../controllers/managerProducts.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticate } from '../middleware/auth.js';
import { requireManagerApproval } from '../middleware/managerApproval.js';
import { validate } from '../middleware/validate.js';
import {
  managerCategoryCatalogAddSchema,
  managerProductCreateSchema,
  managerProductIdParamsSchema,
  managerProductListQuerySchema,
  managerProductUpdateSchema,
  managerOrderListQuerySchema,
  managerOrderStatusBodySchema,
  orderParamsSchema,
  managerStockAdjustmentSchema,
} from '../validators/schemas.js';

const router = Router();
export const approvedManagerAuthorization = [authenticate, requireManagerApproval] as const;

router.get(
  '/categories',
  ...approvedManagerAuthorization,
  asyncHandler(managerProductsController.listCategories)
);
router.get(
  '/categories/catalog',
  ...approvedManagerAuthorization,
  asyncHandler(managerProductsController.listCategoryCatalog)
);
router.post(
  '/categories',
  ...approvedManagerAuthorization,
  validate({ body: managerCategoryCatalogAddSchema }),
  asyncHandler(managerProductsController.addCategoryFromCatalog)
);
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

router.get(
  '/orders',
  ...approvedManagerAuthorization,
  validate({ query: managerOrderListQuerySchema }),
  asyncHandler(managerOrdersController.list)
);
router.get(
  '/orders/:id',
  ...approvedManagerAuthorization,
  validate({ params: orderParamsSchema }),
  asyncHandler(managerOrdersController.get)
);
router.patch(
  '/orders/:id/status',
  ...approvedManagerAuthorization,
  validate({ params: orderParamsSchema, body: managerOrderStatusBodySchema }),
  asyncHandler(managerOrdersController.updateStatus)
);

export default router;
