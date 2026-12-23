import { ClientSession, Filter, ObjectId } from 'mongodb';
import { getMongoClient, orders, payments, products } from '../db/collections.js';
import { Order } from '../types/database.js';
import { normalizeRefundItems } from './orderService.js';
import { ServiceError } from './serviceError.js';

const PAYMENT_DEADLINE_MS = 60 * 60 * 1000;
const DEFAULT_BATCH_SIZE = 100;

export interface UnpaidOrderExpiryTransaction {
  findExpiredOrder(orderId: ObjectId, cutoff: Date): Promise<Order | null>;
  cancelExpiredOrder(order: Order, updatedAt: Date): Promise<boolean>;
  failPendingPayments(order: Order, updatedAt: Date): Promise<void>;
  restockProduct(
    productId: ObjectId,
    storeId: ObjectId,
    quantity: number,
    updatedAt: Date
  ): Promise<boolean>;
}

export interface UnpaidOrderExpiryStore {
  findExpiredOrderIds(cutoff: Date, limit: number): Promise<ObjectId[]>;
  withTransaction<T>(work: (transaction: UnpaidOrderExpiryTransaction) => Promise<T>): Promise<T>;
}

function createMongoTransaction(session: ClientSession): UnpaidOrderExpiryTransaction {
  return {
    findExpiredOrder: (orderId, cutoff) =>
      orders().findOne(
        {
          _id: orderId,
          paymentProvider: 'sslcommerz',
          createdAt: { $lte: cutoff },
          paymentStatus: { $ne: 'paid' },
          status: { $nin: ['cancelled', 'delivered'] },
        },
        { session }
      ),
    async cancelExpiredOrder(order, updatedAt) {
      if (!order._id) return false;
      const paymentIdFilter = order.paymentId
        ? { paymentId: order.paymentId }
        : { paymentId: { $exists: false } };
      const result = await orders().updateOne(
        {
          _id: order._id,
          paymentProvider: 'sslcommerz',
          storeId: order.storeId,
          status: order.status,
          paymentStatus: order.paymentStatus,
          createdAt: { $lte: new Date(updatedAt.getTime() - PAYMENT_DEADLINE_MS) },
          ...paymentIdFilter,
        },
        {
          $set: {
            status: 'cancelled',
            paymentStatus: order.paymentStatus === 'refunded' ? 'refunded' : 'failed',
            updatedAt,
          },
        },
        { session }
      );
      return result.matchedCount === 1;
    },
    async failPendingPayments(order, updatedAt) {
      if (!order._id) return;
      await payments().updateMany(
        {
          orderId: order._id,
          userId: order.userId,
          storeId: order.storeId,
          provider: 'sslcommerz',
          status: 'pending',
        },
        { $set: { status: 'failed', updatedAt } },
        { session }
      );
    },
    async restockProduct(productId, storeId, quantity, updatedAt) {
      const result = await products().findOneAndUpdate(
        {
          _id: productId,
          storeId,
          stock: { $gte: 0, $lte: Number.MAX_SAFE_INTEGER - quantity },
        },
        { $inc: { stock: quantity }, $set: { updatedAt } },
        { returnDocument: 'after', session }
      );
      return result !== null;
    },
  };
}

function createMongoStore(): UnpaidOrderExpiryStore {
  return {
    async findExpiredOrderIds(cutoff, limit) {
      const expiredOrders = await orders()
        .find({
          paymentProvider: 'sslcommerz',
          createdAt: { $lte: cutoff },
          paymentStatus: { $ne: 'paid' },
          status: { $nin: ['cancelled', 'delivered'] },
        } satisfies Filter<Order>)
        .sort({ createdAt: 1, _id: 1 })
        .limit(limit)
        .project({ _id: 1 })
        .toArray();
      return expiredOrders.flatMap((order) => (order._id ? [order._id] : []));
    },
    async withTransaction<T>(work: (transaction: UnpaidOrderExpiryTransaction) => Promise<T>) {
      const client = getMongoClient();
      if (!client) throw new ServiceError('MongoDB client not connected', 503);
      const session = client.startSession();
      try {
        session.startTransaction();
        const result = await work(createMongoTransaction(session));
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
}

export function createUnpaidOrderExpiryService(
  dependencies: {
    store?: UnpaidOrderExpiryStore;
    now?: () => Date;
    onOrderError?: (orderId: ObjectId, error: unknown) => void;
  } = {}
) {
  const store = dependencies.store ?? createMongoStore();
  const now = dependencies.now ?? (() => new Date());
  const onOrderError =
    dependencies.onOrderError ??
    ((orderId, error) =>
      console.error(`Could not expire unpaid order ${orderId.toHexString()}`, error));

  return {
    async expireUnpaidOrders(): Promise<number> {
      const timestamp = now();
      const cutoff = new Date(timestamp.getTime() - PAYMENT_DEADLINE_MS);
      const orderIds = await store.findExpiredOrderIds(cutoff, DEFAULT_BATCH_SIZE);
      let cancelledCount = 0;

      for (const orderId of orderIds) {
        try {
          const cancelled = await store.withTransaction(async (transaction) => {
            const order = await transaction.findExpiredOrder(orderId, cutoff);
            if (!order || !(await transaction.cancelExpiredOrder(order, timestamp))) {
              return false;
            }

            await transaction.failPendingPayments(order, timestamp);
            for (const item of normalizeRefundItems(order.items)) {
              if (
                !(await transaction.restockProduct(
                  item.productId,
                  order.storeId,
                  item.quantity,
                  timestamp
                ))
              ) {
                throw new ServiceError('Expired order inventory could not be restored safely', 409);
              }
            }
            return true;
          });
          if (cancelled) cancelledCount += 1;
        } catch (error) {
          onOrderError(orderId, error);
        }
      }

      return cancelledCount;
    },
  };
}

export const unpaidOrderExpiryService = createUnpaidOrderExpiryService();
