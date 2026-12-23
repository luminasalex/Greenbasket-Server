import { Router } from 'express';
import { adminController } from '../controllers/admin.js';
import { adminProductsController } from '../controllers/adminProducts.js';
import { bannerController } from '../controllers/banners.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticate } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validate } from '../middleware/validate.js';
import {
  adminManagerApprovalBodySchema,
  adminPaymentListQuerySchema,
  adminProductIdParamsSchema,
  adminProductListQuerySchema,
  adminProductUpdateSchema,
  adminRecordIdParamsSchema,
  adminUserActiveBodySchema,
  adminUserListQuerySchema,
  bannerBodySchema,
  productSchema,
} from '../validators/schemas.js';

const router = Router();
export const adminAuthorization = [authenticate, requireRole('admin')] as const;

router.get(
  '/users',
  ...adminAuthorization,
  validate({ query: adminUserListQuerySchema }),
  asyncHandler(adminController.listUsers)
);
router.patch(
  '/users/:id/approve',
  ...adminAuthorization,
  validate({ params: adminRecordIdParamsSchema, body: adminManagerApprovalBodySchema }),
  asyncHandler(adminController.setManagerApproval)
);
router.patch(
  '/users/:id/activate',
  ...adminAuthorization,
  validate({ params: adminRecordIdParamsSchema, body: adminUserActiveBodySchema }),
  asyncHandler(adminController.setUserActive)
);
router.get(
  '/products',
  ...adminAuthorization,
  validate({ query: adminProductListQuerySchema }),
  asyncHandler(adminProductsController.list)
);
router.post(
  '/products',
  ...adminAuthorization,
  validate({ body: productSchema }),
  asyncHandler(adminProductsController.create)
);
router.put(
  '/products/:id',
  ...adminAuthorization,
  validate({ params: adminProductIdParamsSchema, body: adminProductUpdateSchema }),
  asyncHandler(adminProductsController.update)
);
router.delete(
  '/products/:id',
  ...adminAuthorization,
  validate({ params: adminProductIdParamsSchema }),
  asyncHandler(adminProductsController.remove)
);
router.get(
  '/payments',
  ...adminAuthorization,
  validate({ query: adminPaymentListQuerySchema }),
  asyncHandler(adminController.listPayments)
);
router.get(
  '/payments/:id',
  ...adminAuthorization,
  validate({ params: adminRecordIdParamsSchema }),
  asyncHandler(adminController.getPayment)
);
router.get(
  '/banners',
  ...adminAuthorization,
  asyncHandler(bannerController.listAll)
);
router.post(
  '/banners',
  ...adminAuthorization,
  validate({ body: bannerBodySchema }),
  asyncHandler(bannerController.create)
);
router.patch(
  '/banners/:id',
  ...adminAuthorization,
  validate({ params: adminRecordIdParamsSchema, body: bannerBodySchema }),
  asyncHandler(bannerController.update)
);
router.delete(
  '/banners/:id',
  ...adminAuthorization,
  validate({ params: adminRecordIdParamsSchema }),
  asyncHandler(bannerController.remove)
);

export default router;
