import { ClientSession, Filter, ObjectId } from 'mongodb';
import { getMongoClient, orders, payments, products, profiles, stores } from '../db/collections.js';
import { Order, OrderStatus, PaymentStatus, Profile, Store } from '../types/database.js';
import { ManagerOrderListQuery, managerOrderListQuerySchema } from '../validators/schemas.js';
import { ServiceError } from './serviceError.js';
import { normalizeRefundItems } from './orderService.js';
import { toObjectId } from './serviceValidation.js';

type ManagerOrderIdentity = Pick<
  Order,
  '_id' | 'storeId' | 'userId' | 'status' | 'paymentStatus' | 'total'
> & { paymentId?: ObjectId };

export interface ManagerOrderTransaction {
  findOrderById(id: ObjectId, storeId: ObjectId): Promise<Order | null>;
  updateOrderStatus(
    order: ManagerOrderIdentity,
    status: OrderStatus,
    paymentStatus: PaymentStatus | undefined,
    updatedAt: Date
  ): Promise<Order | null>;
  updatePendingCodPayment(
    order: ManagerOrderIdentity,
    status: 'paid' | 'failed',
    updatedAt: Date
  ): Promise<boolean>;
  restockProduct(
    productId: ObjectId,
    storeId: ObjectId,
    quantity: number,
    updatedAt: Date
  ): Promise<boolean>;
}

export interface ManagerOrderDataStore {
  findManagerById(id: ObjectId): Promise<Profile | null>;
  findOwnedActiveStore(storeId: ObjectId, ownerId: ObjectId): Promise<Store | null>;
  findOrderById(id: ObjectId, storeId: ObjectId): Promise<Order | null>;
  listOrders(filter: Filter<Order>, skip: number, limit: number): Promise<Order[]>;
  countOrders(filter: Filter<Order>): Promise<number>;
  withTransaction<T>(work: (transaction: ManagerOrderTransaction) => Promise<T>): Promise<T>;
}

function createMongoOrderTransaction(session: ClientSession): ManagerOrderTransaction {
  return {
    findOrderById: (id, storeId) => orders().findOne({ _id: id, storeId }, { session }),
    async updateOrderStatus(order, status, paymentStatus, updatedAt) {
      if (!order._id) return null;
      const paymentIdFilter = order.paymentId
        ? { paymentId: order.paymentId }
        : { paymentId: { $exists: false } };
      const updates: Partial<Order> = {
        status,
        updatedAt,
        ...(paymentStatus !== undefined ? { paymentStatus } : {}),
      };
      return orders().findOneAndUpdate(
        {
          _id: order._id,
          storeId: order.storeId,
          status: order.status,
          paymentStatus: order.paymentStatus,
          ...paymentIdFilter,
        },
        { $set: updates },
        { returnDocument: 'after', session }
      );
    },
    async updatePendingCodPayment(order, status, updatedAt) {
      if (!order._id || !order.paymentId) return false;
      const result = await payments().updateOne(
        {
          _id: order.paymentId,
          orderId: order._id,
          userId: order.userId,
          storeId: order.storeId,
          amount: order.total,
          provider: 'cod',
          status: 'pending',
        },
        { $set: { status, updatedAt } },
        { session }
      );
      return result.matchedCount === 1;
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

function createDefaultStore(): ManagerOrderDataStore {
  return {
    findManagerById: (id) => profiles().findOne({ _id: id }),
    findOwnedActiveStore: (storeId, ownerId) =>
      stores().findOne({ _id: storeId, ownerId, isActive: true }),
    findOrderById: (id, storeId) => orders().findOne({ _id: id, storeId }),
    listOrders: (filter, skip, limit) =>
      orders().find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).toArray(),
    countOrders: (filter) => orders().countDocuments(filter),
    async withTransaction<T>(work: (transaction: ManagerOrderTransaction) => Promise<T>) {
      const client = getMongoClient();
      if (!client) throw new ServiceError('MongoDB client not connected', 503);
      const session = client.startSession();
      try {
        session.startTransaction();
        const result = await work(createMongoOrderTransaction(session));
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

const cancellableStatuses: readonly OrderStatus[] = [
  'pending',
  'confirmed',
  'processing',
  'ready_for_delivery',
];

const nextStatuses: Partial<Record<OrderStatus, OrderStatus>> = {
  pending: 'confirmed',
  confirmed: 'processing',
  processing: 'ready_for_delivery',
  ready_for_delivery: 'out_for_delivery',
  out_for_delivery: 'delivered',
};

export function createManagerOrderService(
  dependencies: { store?: ManagerOrderDataStore; now?: () => Date } = {}
) {
  const store = dependencies.store ?? createDefaultStore();
  const now = dependencies.now ?? (() => new Date());

  async function requireOwnedStore(managerProfileId: ObjectId | string): Promise<Store> {
    const managerId = toObjectId(managerProfileId, 'Store manager profile ID');
    const manager = await store.findManagerById(managerId);
    if (
      !manager?._id?.equals(managerId) ||
      manager.role !== 'store_manager' ||
      !manager.isActive ||
      !manager.isApproved
    ) {
      throw new ServiceError('Approved active store manager profile required', 403);
    }
    if (!manager.storeId) throw new ServiceError('No store is assigned to this manager', 403);

    const ownedStore = await store.findOwnedActiveStore(manager.storeId, managerId);
    if (!ownedStore?._id) {
      throw new ServiceError('No active store is owned by this manager', 403);
    }
    return ownedStore;
  }

  return {
    async listOrders(
      managerProfileId: ObjectId | string,
      input: ManagerOrderListQuery
    ): Promise<{ orders: Order[]; total: number; page: number; totalPages: number }> {
      const query = managerOrderListQuerySchema.parse(input);
      const ownedStore = await requireOwnedStore(managerProfileId);
      const filter: Filter<Order> = { storeId: ownedStore._id! };
      if (query.orderId) filter._id = toObjectId(query.orderId, 'Order ID');
      if (query.status) filter.status = query.status;
      if (query.paymentStatus) filter.paymentStatus = query.paymentStatus;
      if (query.paymentProvider) filter.paymentProvider = query.paymentProvider;

      const skip = (query.page - 1) * query.limit;
      const [orderList, total] = await Promise.all([
        store.listOrders(filter, skip, query.limit),
        store.countOrders(filter),
      ]);
      return {
        orders: orderList,
        total,
        page: query.page,
        totalPages: Math.ceil(total / query.limit),
      };
    },

    async getOrder(
      managerProfileId: ObjectId | string,
      orderId: ObjectId | string
    ): Promise<Order> {
      const ownedStore = await requireOwnedStore(managerProfileId);
      const id = toObjectId(orderId, 'Order ID');
      const order = await store.findOrderById(id, ownedStore._id!);
      if (!order) throw new ServiceError('Order not found', 404);
      return order;
    },

    async updateStatus(
      managerProfileId: ObjectId | string,
      orderId: ObjectId | string,
      nextStatus: OrderStatus
    ): Promise<Order> {
      const ownedStore = await requireOwnedStore(managerProfileId);
      const id = toObjectId(orderId, 'Order ID');

      return store.withTransaction(async (transaction) => {
        const order = await transaction.findOrderById(id, ownedStore._id!);
        if (!order) throw new ServiceError('Order not found', 404);
        if (order.status === 'cancelled') {
          throw new ServiceError('Cancelled orders are terminal', 409);
        }

        const isCancellation = nextStatus === 'cancelled';
        const canAdvanceWithoutOnlinePayment =
          order.paymentProvider === 'cod' && order.paymentStatus === 'pending';
        if (
          !isCancellation &&
          order.paymentStatus !== 'paid' &&
          !canAdvanceWithoutOnlinePayment
        ) {
          throw new ServiceError('Order payment must be completed before status can advance', 409);
        }
        if (isCancellation) {
          if (!cancellableStatuses.includes(order.status)) {
            throw new ServiceError('Order cannot be cancelled after dispatch', 409);
          }
          if (order.paymentStatus === 'paid') {
            throw new ServiceError('Paid orders cannot be cancelled by a store manager', 409);
          }
        } else if (nextStatuses[order.status] !== nextStatus) {
          throw new ServiceError('Invalid or repeated order status transition', 409);
        }

        const timestamp = now();
        let nextPaymentStatus: PaymentStatus | undefined;
        if (
          order.paymentProvider === 'cod' &&
          isCancellation &&
          order.paymentStatus === 'pending'
        ) {
          if (!(await transaction.updatePendingCodPayment(order, 'failed', timestamp))) {
            throw new ServiceError('COD payment changed while cancelling the order', 409);
          }
          nextPaymentStatus = 'failed';
        } else if (order.paymentProvider === 'cod' && nextStatus === 'delivered') {
          if (order.paymentStatus !== 'pending') {
            throw new ServiceError('COD order does not have a pending payment', 409);
          }
          if (!(await transaction.updatePendingCodPayment(order, 'paid', timestamp))) {
            throw new ServiceError('COD payment record is missing or no longer pending', 409);
          }
          nextPaymentStatus = 'paid';
        } else if (
          nextStatus === 'delivered' &&
          order.paymentProvider !== 'cod' &&
          order.paymentStatus !== 'paid'
        ) {
          throw new ServiceError('Order must be paid before it can be delivered', 409);
        }

        const updated = await transaction.updateOrderStatus(
          order,
          nextStatus,
          nextPaymentStatus,
          timestamp
        );
        if (!updated)
          throw new ServiceError('Order changed while status update was processing', 409);

        if (isCancellation) {
          for (const { productId, quantity } of normalizeRefundItems(order.items)) {
            if (
              !(await transaction.restockProduct(productId, order.storeId, quantity, timestamp))
            ) {
              throw new ServiceError('Order inventory could not be restored safely', 409);
            }
          }
        }
        return updated;
      });
    },
  };
}

export const managerOrderService = createManagerOrderService();
