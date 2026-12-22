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

  async findActive(): Promise<Store[]> {
    return this.find({ isActive: true });
  }
}
