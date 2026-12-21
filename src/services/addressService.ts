/**
 * Address service — customer address operations.
 *
 * Rules (from implementation plan §6.4, §6.11):
 * - Addresses are customer-only; store managers/admins cannot access customer addresses.
 * - Each address is linked to `userId` → `profiles._id`.
 * - Addresses have a `label` ('home', 'work', 'other') and an `isDefault` flag.
 * - Only one address can be set as default per user at a time.
 * - Server-side enforcement: never trust client-provided `userId`; always use
 *   the authenticated user's ID from the session.
 */

import { ObjectId } from 'mongodb';
import { addresses, profiles } from '../db/collections.js';
import { Profile, Address } from '../types/database.js';
import { sendError, sendSuccess } from '../lib/response.js';
import { requireRole } from '../middleware/rbac.js';

/**
 * Add a new address for the authenticated customer.
 * - Validates that the user's profile exists and is a customer.
 * - If `isDefault` is true, unsets any existing default address for the user.
 * - Returns the created address.
 */
export async function createAddress(
  userId: ObjectId,
  addressData: {
    label: Address['label'];
    firstName: string;
    lastName: string;
    street: string;
    city: string;
    state: string;
    zipCode: string;
    country: string;
    phone: string;
    isDefault?: boolean;
  }
): Promise<Address | { error: string; status: number }> {
  // Verify the user profile exists and is a customer
  const profile = await profiles().findOne({ _id: userId });
  if (!profile) {
    return { error: 'User profile not found', status: 404 };
  }
  if (profile.role !== 'customer') {
    return { error: 'Only customers can add addresses', status: 403 };
  }

  // If this is set as default, unset any existing default address
  if (addressData.isDefault) {
    await addresses().updateMany(
      { userId, isDefault: true },
      { $set: { isDefault: false } }
    );
  }

  const newAddress: Address = {
    _id: undefined,
    userId,
    label: addressData.label,
    firstName: addressData.firstName,
    lastName: addressData.lastName,
    street: addressData.street,
    city: addressData.city,
    state: addressData.state,
    zipCode: addressData.zipCode,
    country: addressData.country,
    phone: addressData.phone,
    isDefault: addressData.isDefault ?? false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const result = await addresses().insertOne(newAddress);
  const createdAddress = { ...newAddress, _id: result.insertedId as ObjectId } as Address;

  return createdAddress;
}

/**
 * Get all addresses for the authenticated user.
 */
export async function getUserAddresses(userId: ObjectId): Promise<Address[]> {
  return addresses().find({ userId }).sort({ createdAt: -1 }).toArray();
}

/**
 * Get the default address for the authenticated user.
 */
export async function getDefaultAddress(userId: ObjectId): Promise<Address | null> {
  return addresses().findOne({ userId, isDefault: true });
}

/**
 * Update an existing address.
 * - Only the owner (userId) can update their own address.
 * - Validates that the address exists and belongs to the user.
 */
export async function updateAddress(
  userId: ObjectId,
  addressId: ObjectId | string,
  addressData: Partial<{
    label: Address['label'];
    firstName: string;
    lastName: string;
    street: string;
    city: string;
    state: string;
    zipCode: string;
    country: string;
    phone: string;
    isDefault: boolean;
  }>
): Promise<Address | { error: string; status: number }> {
  const aid = typeof addressId === 'string' ? new ObjectId(addressId) : addressId;

  // Find the address and verify ownership
  const existing = await addresses().findOne({ _id: aid, userId });
  if (!existing) {
    return { error: 'Address not found or not owned by user', status: 404 };
  }

  // If setting as default, unset other default addresses for this user
  if (addressData.isDefault) {
    await addresses().updateMany(
      { userId, _id: { $ne: aid } },
      { $set: { isDefault: false } }
    );
  }

  // Prepare update data (only include provided fields)
  const updateData: Record<string, unknown> = {
    updatedAt: new Date(),
  };
  const allowedFields = [
    'label', 'firstName', 'lastName', 'street', 'city', 'state', 'zipCode', 'country', 'phone', 'isDefault'
  ];
  for (const field of allowedFields) {
    if (field in addressData && addressData[field as keyof typeof addressData] !== undefined) {
      updateData[field] = addressData[field as keyof typeof addressData];
    }
  }

  // Remove isDefault from update if we just unset others above — but let the caller decide
  // Actually, let's just set what was provided
  delete updateData.isDefault; // we handled default logic above

  await addresses().updateOne({ _id: aid }, { $set: updateData });

  const updated = await addresses().findOne({ _id: aid });
  return updated ?? { error: 'Address update failed', status: 500 };
}

/**
 * Delete an address.
 * - Only the owner can delete their own address.
 * - Cannot delete the last default address if no other default exists.
 */
export async function deleteAddress(
  userId: ObjectId,
  addressId: ObjectId | string
): Promise<{ success: boolean; message?: string } | { error: string; status: number }> {
  const aid = typeof addressId === 'string' ? new ObjectId(addressId) : addressId;

  // Find the address and verify ownership
  const existing = await addresses().findOne({ _id: aid, userId });
  if (!existing) {
    return { error: 'Address not found or not owned by user', status: 404 };
  }

  // Check if this is the only default address
  const defaultCount = await addresses().countDocuments({ userId, isDefault: true });
  if (existing.isDefault && defaultCount <= 1) {
    return { error: 'Cannot delete the only default address. Set a new default first.', status: 400 };
  }

  await addresses().deleteOne({ _id: aid });

  return { success: true, message: 'Address deleted successfully' };
}