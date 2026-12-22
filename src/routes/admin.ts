import { Router } from 'express';
import { adminController } from '../controllers/admin.js';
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

export default router;
