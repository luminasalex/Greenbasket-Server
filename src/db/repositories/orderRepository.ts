import { ObjectId } from 'mongodb';
import { Order } from '../../types/database.js';
import { orders } from '../collections.js';
import { BaseRepository } from './baseRepository.js';

export class OrderRepository extends BaseRepository<Order> {
  constructor() {
    super(orders());
  }

  async findByUserId(userId: ObjectId): Promise<Order[]> {
    return this.find({ userId });
  }

  async findByStore(storeId: ObjectId): Promise<Order[]> {
    return this.find({ storeId });
  }

  async findByStatus(status: Order['status']): Promise<Order[]> {
    return this.find({ status });
  }

  async findByStoreAndStatus(
    storeId: ObjectId,
    status: Order['status']
  ): Promise<Order[]> {
    return this.find({ storeId, status });
  }
}
