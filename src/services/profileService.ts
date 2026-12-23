import { ObjectId } from 'mongodb';
import { profiles } from '../db/collections.js';
import { Profile } from '../types/database.js';
import { customerProfileUpdateSchema } from '../validators/schemas.js';
import { ServiceError } from './serviceError.js';

export interface ProfileDataStore {
  findById(id: ObjectId): Promise<Profile | null>;
  updateById(
    id: ObjectId,
    updates: Partial<Pick<Profile, 'name' | 'phone' | 'image'>>,
    updatedAt: Date
  ): Promise<Profile | null>;
}

function createDefaultStore(): ProfileDataStore {
  return {
    findById: (id) => profiles().findOne({ _id: id }),
    async updateById(id, updates, updatedAt) {
      await profiles().updateOne(
        { _id: id, isActive: true },
        { $set: { ...updates, updatedAt } }
      );
      return profiles().findOne({ _id: id, isActive: true });
    },
  };
}

export function createProfileService(dependencies: {
  store?: ProfileDataStore;
  now?: () => Date;
} = {}) {
  const store = dependencies.store ?? createDefaultStore();
  const now = dependencies.now ?? (() => new Date());

  async function getActiveProfile(profileId: ObjectId): Promise<Profile> {
    const profile = await store.findById(profileId);
    if (!profile) throw new ServiceError('Profile not found', 404);
    if (!profile.isActive) throw new ServiceError('Profile is inactive', 403);
    return profile;
  }

  return {
    getProfile: getActiveProfile,

    async updateProfile(
      profileId: ObjectId,
      input: unknown
    ): Promise<Profile> {
      const current = await getActiveProfile(profileId);
      const parsed = customerProfileUpdateSchema.safeParse(input);
      if (!parsed.success) {
        throw new ServiceError(
          parsed.error.issues[0]?.message ?? 'Invalid profile update',
          400
        );
      }

      const updated = await store.updateById(profileId, parsed.data, now());
      if (!updated) {
        throw new ServiceError('Profile changed while the update was processing', 409);
      }
      if (updated.role !== current.role || updated.betterAuthId !== current.betterAuthId) {
        throw new ServiceError('Profile identity changed unexpectedly', 409);
      }
      return updated;
    },
  };
}

export const profileService = createProfileService();
