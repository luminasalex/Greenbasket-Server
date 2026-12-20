import { ObjectId } from 'mongodb';
import { Payment } from '../../types/database.js';
import { payments } from '../collections.js';
import { BaseRepository } from './baseRepository.js';

export class PaymentRepository extends BaseRepository<Payment> {
  constructor() {
    super(payments());
  }

  async findByOrderId(orderId: ObjectId): Promise<Payment[]> {
    return this.find({ orderId });
  }

  async findByTransactionId(transactionId: string): Promise<Payment | null> {
    return this.findOne({ transactionId });
  }

  async findByUserId(userId: ObjectId): Promise<Payment[]> {
    return this.find({ userId });
  }

  async findByStatus(status: Payment['status']): Promise<Payment[]> {
    return this.find({ status });
  }
}
