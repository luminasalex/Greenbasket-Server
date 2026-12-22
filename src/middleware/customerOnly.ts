import { authenticate } from './auth.js';
import { requireRole } from './rbac.js';

/**
 * Customer-only route access.
 *
 * Composes the existing `authenticate` middleware (verified Better Auth
 * session) with `requireRole('customer')` (server-side profile role check).
 * The authenticated user's profile ID is the only user ID ever trusted;
 * client-provided user IDs, roles, or ownership claims are ignored.
 *
 * Usage: `router.get('/', ...requireCustomer, asyncHandler(controller))`
 */
export const requireCustomer = [authenticate, requireRole('customer')];
