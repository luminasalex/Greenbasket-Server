import { Router } from 'express';
import { adminController } from '../controllers/admin.js';
import { bannerController } from '../controllers/banners.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticate } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validate } from '../middleware/validate.js';
import {
  adminManagerApprovalBodySchema,
  adminPaymentListQuerySchema,
  adminRecordIdParamsSchema,
  adminUserActiveBodySchema,
  adminUserListQuerySchema,
  bannerBodySchema,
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
