import { ObjectId } from 'mongodb';
import { Address } from '../../types/database.js';
import { addresses } from '../collections.js';
import { BaseRepository } from './baseRepository.js';

export class AddressRepository extends BaseRepository<Address> {
  constructor() {
    super(addresses());
  }

  async findByUserId(userId: ObjectId): Promise<Address[]> {
    return this.find({ userId });
  }

  async findDefaultByUserId(userId: ObjectId): Promise<Address | null> {
    return this.findOne({ userId, isDefault: true });
  }
}
