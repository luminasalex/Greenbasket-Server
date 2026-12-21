/**
 * Customer service — customer profile read/update.
 *
 * Rules (from implementation plan §6.4, §6.11, §7.4):
 * - Customer profile is linked via `profiles._id` → `betterAuthId` → Better Auth `user`.
 * - Customers can read their own profile and update name/phone/image.
 * - Image must be a valid HTTP(S) URL — never file upload, base64, or blob.
 * - Store managers/admins cannot access customer profile endpoints.
 * - Server-side enforcement: never trust client-provided `userId` or `role`.
 */

import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { profiles } from '../db/collections.js';
import { Profile } from '../types/database.js';
import { ImageUrlSchema } from '../validators/schemas.js';
import { ServiceError } from './serviceError.js';

const customerProfileUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    phone: z.string().trim().max(40).optional(),
    image: ImageUrlSchema.optional(),
  })
  .strict()
  .refine((updates) => Object.keys(updates).length > 0, {
    message: 'At least one profile field must be provided',
  });

/**
 * Read the authenticated customer's profile.
 * The `userId` is provided by the authentication middleware.
 */
export async function getCustomerProfile(userId: ObjectId): Promise<Profile> {
  const profile = await profiles().findOne({ _id: userId });
  if (!profile) {
    throw new ServiceError('Profile not found', 404);
  }
  if (profile.role !== 'customer') {
    throw new ServiceError('Access denied: customer profile only', 403);
  }
  if (!profile.isActive) {
    throw new ServiceError('Customer account is inactive', 403);
  }
  return profile;
}

/**
 * Update the authenticated customer's profile.
 * - Only name, phone, and image fields are updatable.
 * - Image must be a valid HTTP(S) URL (validated via Zod).
 * - Other fields (role, isApproved, etc.) are rejected and cannot be changed by the customer.
 */
export async function updateCustomerProfile(userId: ObjectId, updates: unknown): Promise<Profile> {
  await getCustomerProfile(userId);

  const parsedUpdates = customerProfileUpdateSchema.safeParse(updates);
  if (!parsedUpdates.success) {
    throw new ServiceError(parsedUpdates.error.issues[0]?.message ?? 'Invalid profile update', 400);
  }

  const update = {
    updatedAt: new Date(),
    ...parsedUpdates.data,
  };
  const result = await profiles().updateOne(
    { _id: userId, role: 'customer', isActive: true },
    { $set: update }
  );

  if (result.matchedCount === 0) {
    throw new ServiceError('Profile not found', 404);
  }

  const updatedProfile = await profiles().findOne({ _id: userId });
  if (!updatedProfile) {
    throw new ServiceError('Profile update failed', 500);
  }

  return updatedProfile;
}

/**
 * Verify that a user owns the profile they're requesting.
 * Used by middleware to enforce customer-only access.
 */
export function verifyCustomerOwnership(userId: ObjectId, requestedUserId: ObjectId): boolean {
  return userId.equals(requestedUserId);
}
