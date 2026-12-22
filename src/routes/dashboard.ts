import { Router } from 'express';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticate } from '../middleware/auth.js';
import { requireCustomer } from '../middleware/customerOnly.js';
import { requireManagerApproval } from '../middleware/managerApproval.js';
import { requireRole } from '../middleware/rbac.js';
import { validate } from '../middleware/validate.js';
import { dashboardController } from '../controllers/dashboard.js';
import {
  customerDashboardOrdersQuerySchema,
  storeDashboardQuerySchema,
} from '../validators/schemas.js';

const router = Router();

const requireAdmin = [authenticate, requireRole('admin')];
const requireApprovedManager = [authenticate, requireManagerApproval];

router.get('/me', authenticate, asyncHandler(dashboardController.getMe));

/**
 * Admin dashboard routes — strictly restricted to admin profiles.
 */
router.get('/admin/stats', ...requireAdmin, asyncHandler(dashboardController.getAdminStats));
router.get('/admin/users', ...requireAdmin, asyncHandler(dashboardController.getAdminUsers));
router.get('/admin/payments', ...requireAdmin, asyncHandler(dashboardController.getAdminPayments));

/**
 * Store manager dashboard routes — strictly restricted to approved managers
 * owning an active store. Store ownership is resolved server-side.
 */
router.get(
  '/manager/stats',
  ...requireApprovedManager,
  validate({ query: storeDashboardQuerySchema }),
  asyncHandler(dashboardController.getManagerStats)
);
router.get(
  '/manager/sales',
  ...requireApprovedManager,
  validate({ query: storeDashboardQuerySchema }),
  asyncHandler(dashboardController.getManagerSales)
);
router.get(
  '/manager/payments',
  ...requireApprovedManager,
  asyncHandler(dashboardController.getManagerPayments)
);

/**
 * Customer dashboard routes — strictly scoped to the session customer.
 */
router.get(
  '/customer/overview',
  ...requireCustomer,
  validate({ query: customerDashboardOrdersQuerySchema }),
  asyncHandler(dashboardController.getCustomerOverview)
);
router.get(
  '/customer/orders',
  ...requireCustomer,
  validate({ query: customerDashboardOrdersQuerySchema }),
  asyncHandler(dashboardController.getCustomerOrders)
);

export default router;
