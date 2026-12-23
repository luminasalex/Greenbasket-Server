import { Router } from 'express';
import { profileController } from '../controllers/profile.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { authenticate } from '../middleware/auth.js';
import { requireRole } from '../middleware/rbac.js';
import { validate } from '../middleware/validate.js';
import { customerProfileUpdateSchema } from '../validators/schemas.js';

const router = Router();
const profileAuthorization = [
  authenticate,
  requireRole('customer', 'store_manager', 'admin'),
];

router.get('/', ...profileAuthorization, asyncHandler(profileController.get));
router.put(
  '/',
  ...profileAuthorization,
  validate({ body: customerProfileUpdateSchema }),
  asyncHandler(profileController.update)
);

export default router;
