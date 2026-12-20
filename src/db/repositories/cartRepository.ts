import { ObjectId } from 'mongodb';
import { Cart } from '../../types/database.js';
import { carts } from '../collections.js';
import { BaseRepository } from './baseRepository.js';

export class CartRepository extends BaseRepository<Cart> {
  constructor() {
    super(carts());
  }

  async findByUserId(userId: ObjectId): Promise<Cart | null> {
    return this.findOne({ userId });
  }
}
