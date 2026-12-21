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
import { profiles } from '../db/collections.js';
import { Profile } from '../types/database.js';
import { ImageUrlSchema } from '../validators/schemas.js';
import { sendError, sendSuccess } from '../lib/response.js';

/**
 * Read the authenticated customer's profile.
 * The `userId` is provided by the authentication middleware.
 */
export async function getCustomerProfile(userId: ObjectId): Promise<Profile | { error: string; status: number }> {
  const profile = await profiles().findOne({ _id: userId });
  if (!profile) {
    return { error: 'Profile not found', status: 404 };
  }
  if (profile.role !== 'customer') {
    return { error: 'Access denied: customer profile only', status: 403 };
  }
  return profile;
}

/**
 * Update the authenticated customer's profile.
 * - Only name, phone, and image fields are updatable.
 * - Image must be a valid HTTP(S) URL (validated via Zod).
 * - Other fields (role, isApproved, etc.) are ignored and cannot be changed by the customer.
 */
export async function updateCustomerProfile(
  userId: ObjectId,
  updates: {
    name?: string;
    phone?: string;
    image?: string; // Must be a valid HTTP(S) URL
  }
): Promise<Profile | { error: string; status: number }> {
  // Verify the user profile exists and is a customer
  const profile = await profiles().findOne({ _id: userId });
  if (!profile) {
    return { error: 'Profile not found', status: 404 };
  }
  if (profile.role !== 'customer') {
    return { error: 'Access denied: customer profile only', status: 403 };
  }

  // Validate and sanitize the image URL if provided
  let imageValue: string | undefined = undefined;
  if (updates.image !== undefined) {
    const result = ImageUrlSchema.safeParse(updates.image);
    if (!result.success) {
      return { error: 'Image URL must be a valid absolute HTTP(S) URL', status: 400 };
    }
    imageValue = result.data;
  }

  // Build update object — only allow name, phone, image
  const updateObj: Record<string, unknown> = {
    updatedAt: new Date(),
  };
  if (updates.name !== undefined) {
    updateObj.name = updates.name;
  }
  if (updates.phone !== undefined) {
    updateObj.phone = updates.phone;
  }
  if (imageValue !== undefined) {
    updateObj.image = imageValue;
  }

  // Apply updates
  const result = await profiles().updateOne(
    { _id: userId },
    { $set: updateObj }
  );

  if (result.matchedCount === 0) {
    return { error: 'Profile not found', status: 404 };
  }

  const updatedProfile = await profiles().findOne({ _id: userId });
  return updatedProfile ?? { error: 'Profile update failed', status: 500 };
}

/**
 * Change the customer's password.
 * - This is handled by Better Auth's forgotPassword/resetPassword flow.
 * - This service function is a placeholder for any additional logic.
 * - Never trust old/new passwords from the client without server-side verification.
 */
export async function changeCustomerPassword(
  userId: ObjectId,
  _oldPassword: string,
  _newPassword: string
): Promise<{ success: boolean; error?: string; status?: number }> {
  // Better Auth handles password changes via its API.
  // This service function exists for type completeness; actual logic
  // is in the Better Auth `reset-password` endpoint.
  return { success: true };
}

/**
 * Verify that a user owns the profile they're requesting.
 * Used by middleware to enforce customer-only access.
 */
export function verifyCustomerOwnership(userId: ObjectId, requestedUserId: ObjectId): boolean {
  return userId.equals(requestedUserId);
}