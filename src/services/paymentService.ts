import { ObjectId } from 'mongodb';
import { getMongoClient, orders, payments } from '../db/collections.js';
import { Order, Payment } from '../types/database.js';
import { isValidMoney } from '../validators/schemas.js';
import { getCustomerProfile } from './customerService.js';
import { ServiceError } from './serviceError.js';
import { toObjectId } from './serviceValidation.js';

export interface PaymentRetryTransaction {
  findOrder(orderId: ObjectId, userId: ObjectId): Promise<Order | null>;
  findActivePayment(orderId: ObjectId): Promise<Payment | null>;
  insertPayment(payment: Omit<Payment, '_id'>): Promise<ObjectId>;
  linkOrderPayment(order: Order, paymentId: ObjectId, updatedAt: Date): Promise<boolean>;
}

export interface PaymentRetryStore {
  withTransaction<T>(work: (transaction: PaymentRetryTransaction) => Promise<T>): Promise<T>;
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    error !== null &&
    typeof error === 'object' &&
    'code' in error &&
    typeof error.code === 'number' &&
    error.code === 11000
  );
}

const mongoPaymentRetryStore: PaymentRetryStore = {
  async withTransaction<T>(work: (transaction: PaymentRetryTransaction) => Promise<T>): Promise<T> {
    const client = getMongoClient();
    if (!client) throw new ServiceError('MongoDB client not connected', 503);

    const session = client.startSession();
    try {
      session.startTransaction();

      const transaction: PaymentRetryTransaction = {
        findOrder: (orderId, userId) => orders().findOne({ _id: orderId, userId }, { session }),
        findActivePayment: (orderId) =>
          payments().findOne({ orderId, provider: 'sslcommerz', status: 'pending' }, { session }),
        insertPayment: async (payment) =>
          (await payments().insertOne(payment, { session })).insertedId,
        linkOrderPayment: async (order, paymentId, updatedAt) => {
          if (!order._id) return false;

          const previousPaymentFilter = order.paymentId
            ? { paymentId: order.paymentId }
            : { paymentId: { $exists: false } };
          const result = await orders().updateOne(
            {
              _id: order._id,
              userId: order.userId,
              storeId: order.storeId,
              paymentProvider: 'sslcommerz',
              status: { $in: ['pending', 'confirmed'] },
              paymentStatus: { $in: ['pending', 'failed'] },
              ...previousPaymentFilter,
            },
            {
              $set: { paymentId, paymentStatus: 'pending', updatedAt },
            },
            { session }
          );
          return result.matchedCount === 1;
        },
      };

      const result = await work(transaction);
      await session.commitTransaction();
      return result;
    } catch (error) {
      if (session.inTransaction()) await session.abortTransaction();
      throw error;
    } finally {
      await session.endSession();
    }
  },
};

export function createPaymentService(
  dependencies: {
    store?: PaymentRetryStore;
    ensureCustomer?: (userId: ObjectId) => Promise<unknown>;
    now?: () => Date;
  } = {}
) {
  const store = dependencies.store ?? mongoPaymentRetryStore;
  const ensureCustomer = dependencies.ensureCustomer ?? getCustomerProfile;
  const now = dependencies.now ?? (() => new Date());

  return {
    async retryPayment(orderId: ObjectId | string, userId: ObjectId): Promise<Payment> {
      await ensureCustomer(userId);
      const id = toObjectId(orderId, 'Order ID');

      try {
        return await store.withTransaction(async (transaction) => {
          const order = await transaction.findOrder(id, userId);
          if (!order) throw new ServiceError('Order not found', 404);
          if (order.paymentProvider !== 'sslcommerz') {
            throw new ServiceError('Only SSLCommerz orders can be retried', 409);
          }
          if (!['pending', 'confirmed'].includes(order.status)) {
            throw new ServiceError('Order cannot be paid in its current state', 409);
          }
          if (!['pending', 'failed'].includes(order.paymentStatus)) {
            throw new ServiceError('Order is not eligible for payment retry', 409);
          }
          if (!isValidMoney(order.total) || order.total <= 0) {
            throw new ServiceError('Order payment amount is invalid', 409);
          }
          if (!order._id || !order.storeId) {
            throw new ServiceError('Order payment details are incomplete', 409);
          }

          const activePayment = await transaction.findActivePayment(order._id);
          if (activePayment) {
            throw new ServiceError('An active payment attempt already exists for this order', 409);
          }

          const timestamp = now();
          const attempt: Omit<Payment, '_id'> = {
            orderId: order._id,
            userId,
            storeId: order.storeId,
            amount: order.total,
            currency: 'USD',
            status: 'pending',
            provider: 'sslcommerz',
            createdAt: timestamp,
            updatedAt: timestamp,
          };
          const paymentId = await transaction.insertPayment(attempt);

          if (!(await transaction.linkOrderPayment(order, paymentId, timestamp))) {
            throw new ServiceError('Order changed while payment retry was processing', 409);
          }

          return { ...attempt, _id: paymentId };
        });
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw new ServiceError('An active payment attempt already exists for this order', 409);
        }
        throw error;
      }
    },
  };
}

export const paymentService = createPaymentService();
export const retryPayment = paymentService.retryPayment;
