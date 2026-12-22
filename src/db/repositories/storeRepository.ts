import { ObjectId } from 'mongodb';
import { Store } from '../../types/database.js';
import { stores } from '../collections.js';
import { BaseRepository } from './baseRepository.js';

export class StoreRepository extends BaseRepository<Store> {
  constructor() {
    super(stores());
  }

  async findBySlug(slug: string): Promise<Store | null> {
    return this.findOne({ slug });
  }

  async findByOwnerId(ownerId: ObjectId): Promise<Store | null> {
    return this.findOne({ ownerId });
  }

  async findActiveByOwnerId(ownerId: ObjectId): Promise<Store | null> {
    return this.findOne({ ownerId, isActive: true });
  }

  async findOrCreateDefaultForOwner(ownerId: ObjectId, ownerName: string): Promise<Store> {
    const name = ownerName.trim() || `Store ${ownerId.toHexString().slice(-6)}`;
    const slugBase =
      name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60) || 'store';
    const slug = `${slugBase}-${ownerId.toHexString()}`;
    const now = new Date();
    const store = await this.collection.findOneAndUpdate(
      { ownerId, slug },
      {
        $setOnInsert: {
          name,
          slug,
          ownerId,
          isActive: true,
          acceptsCod: false,
          createdAt: now,
          updatedAt: now,
        },
      },
      { upsert: true, returnDocument: 'after' }
    );

    if (!store) {
      throw new Error('Failed to provision a store for the approved manager');
    }
    return store;
  }

  async findActive(): Promise<Store[]> {
    return this.find({ isActive: true });
  }
}
