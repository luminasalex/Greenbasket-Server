import { ObjectId } from 'mongodb';
import { getMongoClient, orders, payments } from '../db/collections.js';
import { Order, Payment } from '../types/database.js';
import { isValidMoney } from '../validators/schemas.js';
import { getCustomerProfile } from './customerService.js';
import { ServiceError } from './serviceError.js';
import { toObjectId } from './serviceValidation.js';

export interface PaymentRetryTransaction {
  findOrder(orderId: ObjectId, userId: ObjectId): Promise<Order | null>;
  findPayment(paymentId: ObjectId): Promise<Payment | null>;
  findActivePayment(orderId: ObjectId): Promise<Payment | null>;
  insertPayment(payment: Omit<Payment, '_id'>): Promise<ObjectId>;
  linkOrderPayment(order: Order, paymentId: ObjectId, updatedAt: Date): Promise<boolean>;
}

function isPaymentConcurrencyError(error: unknown): boolean {
  if (isDuplicateKeyError(error)) return true;
  if (error === null || typeof error !== 'object') return false;
  if ('code' in error && typeof error.code === 'number' && error.code === 112) return true;
  return (
    'hasErrorLabel' in error &&
    typeof error.hasErrorLabel === 'function' &&
    error.hasErrorLabel('TransientTransactionError')
  );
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
        findPayment: (paymentId) => payments().findOne({ _id: paymentId }, { session }),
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
              paymentStatus: 'failed',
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
          if (order.paymentStatus !== 'failed') {
            throw new ServiceError('Only failed payments can be retried', 409);
          }
          if (!isValidMoney(order.total) || order.total <= 0) {
            throw new ServiceError('Order payment amount is invalid', 409);
          }
          if (!order._id || !order.storeId) {
            throw new ServiceError('Order payment details are incomplete', 409);
          }
          if (!order.paymentId) {
            throw new ServiceError('The failed payment is not linked to this order', 409);
          }

          const previousPayment = await transaction.findPayment(order.paymentId);
          if (
            !previousPayment ||
            !previousPayment.orderId.equals(order._id) ||
            !previousPayment.userId.equals(userId) ||
            !previousPayment.storeId.equals(order.storeId) ||
            previousPayment.provider !== 'sslcommerz' ||
            previousPayment.status !== 'failed' ||
            previousPayment.amount !== order.total ||
            !['BDT', 'USD'].includes(previousPayment.currency)
          ) {
            throw new ServiceError('The failed payment does not match this order', 409);
          }
          const hasGatewayReference = [
            previousPayment.transactionId,
            previousPayment.valId,
            previousPayment.gatewayResponse?.tran_id,
            previousPayment.gatewayResponse?.val_id,
          ].some((reference) => typeof reference === 'string' && reference.length > 0);
          const safelyRetryable =
            !hasGatewayReference || previousPayment.gatewayResponse?.initiation_status === 'FAILED';
          if (!safelyRetryable) {
            throw new ServiceError(
              'Payment outcome is uncertain; reconcile it before retrying',
              409
            );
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
            currency: 'BDT',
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
        if (isPaymentConcurrencyError(error)) {
          throw new ServiceError('An active payment attempt already exists for this order', 409);
        }
        throw error;
      }
    },
  };
}

export const paymentService = createPaymentService();
export const retryPayment = paymentService.retryPayment;
