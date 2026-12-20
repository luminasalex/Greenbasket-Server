import { ObjectId } from 'mongodb';
import { Profile } from '../../types/database.js';
import { profiles } from '../collections.js';
import { BaseRepository } from './baseRepository.js';

export class ProfileRepository extends BaseRepository<Profile> {
  constructor() {
    super(profiles());
  }

  async findByBetterAuthId(betterAuthId: string): Promise<Profile | null> {
    return this.findOne({ betterAuthId });
  }

  async findByEmail(email: string): Promise<Profile | null> {
    return this.findOne({ email });
  }

  async findByRole(role: Profile['role']): Promise<Profile[]> {
    return this.find({ role });
  }

  async findApprovedManagers(): Promise<Profile[]> {
    return this.find({ role: 'store_manager', isApproved: true });
  }

  async findByStoreId(storeId: ObjectId): Promise<Profile | null> {
    return this.findOne({ storeId });
  }
}
