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

import { ClientSession, ObjectId } from 'mongodb';
import { z } from 'zod';
import { addresses, getMongoClient } from '../db/collections.js';
import { Address } from '../types/database.js';
import { getCustomerProfile } from './customerService.js';
import { ServiceError } from './serviceError.js';
import { toObjectId } from './serviceValidation.js';

const addressFieldsSchema = z.object({
  label: z.enum(['home', 'work', 'other']),
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  street: z.string().trim().min(1),
  city: z.string().trim().min(1),
  state: z.string().trim().min(1),
  zipCode: z.string().trim().min(1),
  country: z.string().trim().min(1),
  phone: z.string().trim().min(1),
});

const createAddressSchema = addressFieldsSchema
  .extend({ isDefault: z.boolean().default(false) })
  .strict();

const updateAddressSchema = addressFieldsSchema
  .partial()
  .extend({ isDefault: z.boolean().optional() })
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one address field must be provided',
  });

async function withAddressTransaction<T>(
  operation: (session: ClientSession) => Promise<T>
): Promise<T> {
  const client = getMongoClient();
  if (!client) {
    throw new ServiceError('MongoDB client not connected', 503);
  }

  const session = client.startSession();
  try {
    session.startTransaction();
    const result = await operation(session);
    await session.commitTransaction();
    return result;
  } catch (error) {
    if (session.inTransaction()) {
      await session.abortTransaction();
    }
    throw error;
  } finally {
    await session.endSession();
  }
}

/**
 * Add a new address for the authenticated customer.
 * - Validates that the user's profile exists and is a customer.
 * - If `isDefault` is true, unsets any existing default address for the user.
 * - Returns the created address.
 */
export async function createAddress(userId: ObjectId, addressData: unknown): Promise<Address> {
  await getCustomerProfile(userId);

  const parsed = createAddressSchema.safeParse(addressData);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? 'Invalid address', 400);
  }

  const newAddress: Omit<Address, '_id'> = {
    userId,
    ...parsed.data,
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const insert = async (session?: ClientSession) => {
    if (parsed.data.isDefault) {
      await addresses().updateMany(
        { userId, isDefault: true },
        { $set: { isDefault: false, updatedAt: new Date() } },
        session ? { session } : {}
      );
    }
    const result = await addresses().insertOne(newAddress, session ? { session } : {});
    return { ...newAddress, _id: result.insertedId };
  };

  return parsed.data.isDefault ? withAddressTransaction(insert) : insert();
}

/**
 * Get all addresses for the authenticated user.
 */
export async function getUserAddresses(userId: ObjectId): Promise<Address[]> {
  await getCustomerProfile(userId);
  return addresses().find({ userId }).sort({ createdAt: -1 }).toArray();
}

/**
 * Get the default address for the authenticated user.
 */
export async function getDefaultAddress(userId: ObjectId): Promise<Address | null> {
  await getCustomerProfile(userId);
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
  addressData: unknown
): Promise<Address> {
  await getCustomerProfile(userId);
  const aid = toObjectId(addressId, 'Address ID');
  const parsed = updateAddressSchema.safeParse(addressData);
  if (!parsed.success) {
    throw new ServiceError(parsed.error.issues[0]?.message ?? 'Invalid address update', 400);
  }

  const update = async (session?: ClientSession) => {
    if (parsed.data.isDefault === true) {
      await addresses().updateMany(
        { userId, _id: { $ne: aid }, isDefault: true },
        { $set: { isDefault: false, updatedAt: new Date() } },
        session ? { session } : {}
      );
    }

    const result = await addresses().updateOne(
      { _id: aid, userId },
      { $set: { ...parsed.data, updatedAt: new Date() } },
      session ? { session } : {}
    );
    if (result.matchedCount === 0) {
      throw new ServiceError('Address not found', 404);
    }

    const updated = await addresses().findOne({ _id: aid, userId }, session ? { session } : {});
    if (!updated) {
      throw new ServiceError('Address update failed', 500);
    }
    return updated;
  };

  return parsed.data.isDefault === true ? withAddressTransaction(update) : update();
}

/**
 * Delete an address.
 * - Only the owner can delete their own address.
 * - If the default is removed, the most recently created address becomes default.
 */
export async function deleteAddress(
  userId: ObjectId,
  addressId: ObjectId | string
): Promise<{ success: true }> {
  await getCustomerProfile(userId);
  const aid = toObjectId(addressId, 'Address ID');
  const existing = await addresses().findOne({ _id: aid, userId });
  if (!existing) {
    throw new ServiceError('Address not found', 404);
  }

  const deleteOwnedAddress = async (session?: ClientSession) => {
    const result = await addresses().deleteOne(
      { _id: aid, userId, isDefault: existing.isDefault },
      session ? { session } : {}
    );
    if (result.deletedCount === 0) {
      throw new ServiceError('Address changed while deletion was processing', 409);
    }

    if (existing.isDefault) {
      await addresses().updateMany(
        { userId, isDefault: true },
        { $set: { isDefault: false, updatedAt: new Date() } },
        session ? { session } : {}
      );
      const nextDefault = await addresses()
        .find({ userId }, session ? { session } : {})
        .sort({ createdAt: -1 })
        .limit(1)
        .next();
      if (nextDefault?._id) {
        await addresses().updateOne(
          { _id: nextDefault._id, userId },
          { $set: { isDefault: true, updatedAt: new Date() } },
          session ? { session } : {}
        );
      }
    }

    return { success: true as const };
  };

  return existing.isDefault ? withAddressTransaction(deleteOwnedAddress) : deleteOwnedAddress();
}

/**
 * Set one of the customer's saved addresses as the default.
 */
export async function setDefaultAddress(
  userId: ObjectId,
  addressId: ObjectId | string
): Promise<Address> {
  await getCustomerProfile(userId);
  const aid = toObjectId(addressId, 'Address ID');

  return withAddressTransaction(async (session) => {
    const result = await addresses().updateOne(
      { _id: aid, userId },
      { $set: { isDefault: true, updatedAt: new Date() } },
      { session }
    );
    if (result.matchedCount === 0) {
      throw new ServiceError('Address not found', 404);
    }

    await addresses().updateMany(
      { userId, _id: { $ne: aid }, isDefault: true },
      { $set: { isDefault: false, updatedAt: new Date() } },
      { session }
    );

    const address = await addresses().findOne({ _id: aid, userId }, { session });
    if (!address) {
      throw new ServiceError('Address update failed', 500);
    }
    return address;
  });
}
