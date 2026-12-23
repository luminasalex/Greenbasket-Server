import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Filter, ObjectId } from 'mongodb';
import { Order, Payment, Profile, Store } from '../types/database.js';
import {
  ManagerOrderDataStore,
  ManagerOrderTransaction,
  createManagerOrderService,
} from './managerOrderService.js';
import { ServiceError } from './serviceError.js';

function makeOrder(
  storeId: ObjectId,
  overrides: Partial<Order> = {},
  productId = new ObjectId()
): Order {
  const now = new Date('2026-12-22T00:00:00.000Z');
  return {
    _id: new ObjectId(),
    userId: new ObjectId(),
    storeId,
    items: [
      {
        productId,
        name: 'Apple',
        slug: 'apple',
        quantity: 2,
        price: 5,
        total: 10,
      },
    ],
    subtotal: 10,
    tax: 0.5,
    shippingFee: 5,
    discount: 0,
    total: 15.5,
    status: 'pending',
    paymentStatus: 'pending',
    paymentProvider: 'cod',
    paymentId: new ObjectId(),
    address: {},
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makePayment(order: Order): Payment {
  return {
    _id: order.paymentId!,
    orderId: order._id!,
    userId: order.userId,
    storeId: order.storeId,
    amount: order.total,
    currency: 'BDT',
    status: order.paymentStatus,
    provider: order.paymentProvider,
    createdAt: order.createdAt,
    updatedAt: order.updatedAt,
  };
}

function createHarness(
  options: {
    managerActive?: boolean;
    managerApproved?: boolean;
    managerStoreId?: ObjectId;
    ownedStore?: boolean;
    orders?: Order[];
    payments?: Payment[];
    stocks?: Map<string, { storeId: ObjectId; stock: number }>;
  } = {}
) {
  const managerId = new ObjectId();
  const storeId = options.managerStoreId ?? options.orders?.[0]?.storeId ?? new ObjectId();
  const manager: Profile = {
    _id: managerId,
    betterAuthId: 'auth-manager',
    email: 'manager@example.com',
    name: 'Manager',
    role: 'store_manager',
    isActive: options.managerActive ?? true,
    isApproved: options.managerApproved ?? true,
    storeId,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const ownedStore: Store = {
    _id: storeId,
    name: 'Green Store',
    slug: 'green-store',
    ownerId: managerId,
    isActive: true,
    acceptsCod: true,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const orderRecords = options.orders ?? [];
  const paymentRecords = options.payments ?? [];
  const stockRecords = options.stocks ?? new Map();
  let capturedFilter: Filter<Order> | undefined;
  let capturedSkip = -1;
  let capturedLimit = -1;

  const transaction: ManagerOrderTransaction = {
    async findOrderById(id, scopedStoreId) {
      return (
        orderRecords.find(
          (order) => order._id?.equals(id) && order.storeId.equals(scopedStoreId)
        ) ?? null
      );
    },
    async updateOrderStatus(order, status, paymentStatus, updatedAt) {
      const current = orderRecords.find(
        (candidate) =>
          candidate._id?.equals(order._id!) &&
          candidate.storeId.equals(order.storeId) &&
          candidate.status === order.status &&
          candidate.paymentStatus === order.paymentStatus &&
          (candidate.paymentId?.equals(order.paymentId!) ?? order.paymentId === undefined)
      );
      if (!current) return null;
      current.status = status;
      if (paymentStatus !== undefined) current.paymentStatus = paymentStatus;
      current.updatedAt = updatedAt;
      return current;
    },
    async updatePendingCodPayment(order, status, updatedAt) {
      const payment = paymentRecords.find(
        (candidate) =>
          candidate._id?.equals(order.paymentId!) &&
          candidate.orderId.equals(order._id!) &&
          candidate.userId.equals(order.userId) &&
          candidate.storeId.equals(order.storeId) &&
          candidate.amount === order.total &&
          candidate.provider === 'cod' &&
          candidate.status === 'pending'
      );
      if (!payment) return false;
      payment.status = status;
      payment.updatedAt = updatedAt;
      return true;
    },
    async restockProduct(productId, scopedStoreId, quantity) {
      const product = stockRecords.get(productId.toHexString());
      if (!product || !product.storeId.equals(scopedStoreId)) return false;
      product.stock += quantity;
      return true;
    },
  };

  const store: ManagerOrderDataStore = {
    async findManagerById(id) {
      return manager._id?.equals(id) ? manager : null;
    },
    async findOwnedActiveStore(id, ownerId) {
      if (options.ownedStore === false) return null;
      return ownedStore._id?.equals(id) && ownedStore.ownerId.equals(ownerId) ? ownedStore : null;
    },
    async findOrderById(id, scopedStoreId) {
      return (
        orderRecords.find(
          (order) => order._id?.equals(id) && order.storeId.equals(scopedStoreId)
        ) ?? null
      );
    },
    async listOrders(filter, skip, limit) {
      capturedFilter = filter;
      capturedSkip = skip;
      capturedLimit = limit;
      const criteria = filter as {
        storeId: ObjectId;
        _id?: ObjectId;
        status?: Order['status'];
        paymentStatus?: Order['paymentStatus'];
        paymentProvider?: Order['paymentProvider'];
      };
      return orderRecords
        .filter(
          (order) =>
            order.storeId.equals(criteria.storeId) &&
            (!criteria._id || order._id?.equals(criteria._id)) &&
            (!criteria.status || order.status === criteria.status) &&
            (!criteria.paymentStatus || order.paymentStatus === criteria.paymentStatus) &&
            (!criteria.paymentProvider || order.paymentProvider === criteria.paymentProvider)
        )
        .slice(skip, skip + limit);
    },
    async countOrders(filter) {
      const criteria = filter as {
        storeId: ObjectId;
        _id?: ObjectId;
        status?: Order['status'];
        paymentStatus?: Order['paymentStatus'];
        paymentProvider?: Order['paymentProvider'];
      };
      return orderRecords.filter(
        (order) =>
          order.storeId.equals(criteria.storeId) &&
          (!criteria._id || order._id?.equals(criteria._id)) &&
          (!criteria.status || order.status === criteria.status) &&
          (!criteria.paymentStatus || order.paymentStatus === criteria.paymentStatus) &&
          (!criteria.paymentProvider || order.paymentProvider === criteria.paymentProvider)
      ).length;
    },
    async withTransaction<T>(work: (tx: ManagerOrderTransaction) => Promise<T>) {
      const previousOrders = orderRecords.map((order) => ({ ...order }));
      const previousPayments = paymentRecords.map((payment) => ({ ...payment }));
      const previousStocks = new Map(
        [...stockRecords].map(([id, product]) => [id, { ...product }])
      );
      try {
        return await work(transaction);
      } catch (error) {
        orderRecords.splice(0, orderRecords.length, ...previousOrders);
        paymentRecords.splice(0, paymentRecords.length, ...previousPayments);
        stockRecords.clear();
        for (const [id, product] of previousStocks) stockRecords.set(id, product);
        throw error;
      }
    },
  };

  return {
    managerId,
    storeId,
    orderRecords,
    paymentRecords,
    stockRecords,
    getListCall: () => ({ filter: capturedFilter, skip: capturedSkip, limit: capturedLimit }),
    service: createManagerOrderService({
      store,
      now: () => new Date('2026-12-22T12:00:00.000Z'),
    }),
  };
}

test('manager order listing applies store-scoped filters and pagination', async () => {
  const storeId = new ObjectId();
  const matching = makeOrder(storeId, { status: 'processing' });
  const anotherStatus = makeOrder(storeId, { status: 'confirmed' });
  const otherStoreOrder = makeOrder(new ObjectId(), { status: 'processing' });
  const harness = createHarness({ orders: [matching, anotherStatus, otherStoreOrder] });

  const result = await harness.service.listOrders(harness.managerId, {
    page: 2,
    limit: 1,
    status: 'processing',
    paymentStatus: 'pending',
    paymentProvider: 'cod',
  });

  assert.deepEqual(result, {
    orders: [],
    total: 1,
    page: 2,
    totalPages: 1,
  });
  const call = harness.getListCall();
  assert.ok(call.filter);
  assert.deepEqual(call.filter, {
    storeId: harness.storeId,
    status: 'processing',
    paymentStatus: 'pending',
    paymentProvider: 'cod',
  });
  assert.equal(call.skip, 1);
  assert.equal(call.limit, 1);
});

test('manager order details are restricted to the active manager owned store', async () => {
  const storeId = new ObjectId();
  const order = makeOrder(storeId);
  const otherStoreOrder = makeOrder(new ObjectId());
  const harness = createHarness({ orders: [order, otherStoreOrder] });

  assert.equal(await harness.service.getOrder(harness.managerId, order._id!), order);
  await assert.rejects(
    harness.service.getOrder(harness.managerId, otherStoreOrder._id!),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 404
  );
});

test('manager order APIs reject unapproved, inactive, or non-owning managers', async () => {
  const cases = [{ managerActive: false }, { managerApproved: false }, { ownedStore: false }];
  for (const options of cases) {
    const harness = createHarness(options);
    await assert.rejects(
      harness.service.listOrders(harness.managerId, { page: 1, limit: 20 }),
      (error: unknown) => error instanceof ServiceError && error.statusCode === 403
    );
  }
});

test('order statuses follow the required sequence and reject repeated or skipped transitions', async () => {
  const order = makeOrder(new ObjectId(), {
    paymentProvider: 'sslcommerz',
    paymentStatus: 'paid',
  });
  const harness = createHarness({ orders: [order] });
  const transitions: Order['status'][] = [
    'confirmed',
    'processing',
    'ready_for_delivery',
    'out_for_delivery',
    'delivered',
  ];

  for (const status of transitions) {
    const updated = await harness.service.updateStatus(harness.managerId, order._id!, status);
    assert.equal(updated.status, status);
  }
  await assert.rejects(
    harness.service.updateStatus(harness.managerId, order._id!, 'delivered'),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );
});

test('manager cannot confirm an unpaid order', async () => {
  const order = makeOrder(new ObjectId(), {
    paymentProvider: 'sslcommerz',
    paymentStatus: 'pending',
  });
  const harness = createHarness({ orders: [order] });

  await assert.rejects(
    harness.service.updateStatus(harness.managerId, order._id!, 'confirmed'),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );
  assert.equal(harness.orderRecords[0]!.status, 'pending');
});

test('manager can advance COD orders and records cash collection on delivery', async () => {
  const order = makeOrder(new ObjectId());
  const payment = makePayment(order);
  const harness = createHarness({ orders: [order], payments: [payment] });

  for (const status of [
    'confirmed',
    'processing',
    'ready_for_delivery',
    'out_for_delivery',
  ] as const) {
    await harness.service.updateStatus(harness.managerId, order._id!, status);
    assert.equal(harness.orderRecords[0]!.paymentStatus, 'pending');
  }

  const delivered = await harness.service.updateStatus(
    harness.managerId,
    order._id!,
    'delivered'
  );
  assert.equal(delivered.status, 'delivered');
  assert.equal(delivered.paymentStatus, 'paid');
  assert.equal(harness.paymentRecords[0]!.status, 'paid');
});

test('COD cancellation fails the pending payment and restores stock transactionally', async () => {
  const productId = new ObjectId();
  const order = makeOrder(new ObjectId(), { status: 'processing' }, productId);
  const payment = makePayment(order);
  const stocks = new Map([[productId.toHexString(), { storeId: order.storeId, stock: 3 }]]);
  const harness = createHarness({ orders: [order], payments: [payment], stocks });

  const updated = await harness.service.updateStatus(harness.managerId, order._id!, 'cancelled');

  assert.equal(updated.status, 'cancelled');
  assert.equal(updated.paymentStatus, 'failed');
  assert.equal(harness.paymentRecords.length, 1);
  assert.equal(harness.paymentRecords[0].status, 'failed');
  assert.equal(harness.stockRecords.get(productId.toHexString())?.stock, 5);
});

test('cancellation is allowed only through ready_for_delivery', async () => {
  const storeId = new ObjectId();
  const cancellable: Order['status'][] = [
    'pending',
    'confirmed',
    'processing',
    'ready_for_delivery',
  ];
  const stockRecords = new Map<string, { storeId: ObjectId; stock: number }>();
  const orders = cancellable.map((status) => {
    const productId = new ObjectId();
    stockRecords.set(productId.toHexString(), { storeId, stock: 2 });
    return makeOrder(storeId, { status, paymentProvider: 'sslcommerz' }, productId);
  });
  const harness = createHarness({ managerStoreId: storeId, orders, stocks: stockRecords });

  for (const order of orders) {
    const updated = await harness.service.updateStatus(harness.managerId, order._id!, 'cancelled');
    assert.equal(updated.status, 'cancelled');
  }
});

test('cancellation rejects paid and dispatched orders', async () => {
  const storeId = new ObjectId();
  const paid = makeOrder(storeId, { paymentStatus: 'paid', status: 'processing' });
  const dispatched = makeOrder(storeId, { status: 'out_for_delivery' });
  const delivered = makeOrder(storeId, { status: 'delivered' });
  const harness = createHarness({ orders: [paid, dispatched, delivered] });

  for (const order of [paid, dispatched, delivered]) {
    await assert.rejects(
      harness.service.updateStatus(harness.managerId, order._id!, 'cancelled'),
      (error: unknown) => error instanceof ServiceError && error.statusCode === 409
    );
  }
});

test('COD delivery fails and leaves the order unchanged if its pending payment is absent', async () => {
  const order = makeOrder(new ObjectId(), { status: 'out_for_delivery' });
  const harness = createHarness({ orders: [order] });

  await assert.rejects(
    harness.service.updateStatus(harness.managerId, order._id!, 'delivered'),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );
  assert.equal(harness.orderRecords[0].status, 'out_for_delivery');
  assert.equal(harness.orderRecords[0].paymentStatus, 'pending');
});

test('unpaid SSLCommerz orders cannot be marked delivered', async () => {
  const order = makeOrder(new ObjectId(), {
    status: 'out_for_delivery',
    paymentProvider: 'sslcommerz',
    paymentStatus: 'pending',
  });
  const harness = createHarness({ orders: [order] });

  await assert.rejects(
    harness.service.updateStatus(harness.managerId, order._id!, 'delivered'),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );
  assert.equal(harness.orderRecords[0].status, 'out_for_delivery');
});

test('failed COD payment or inventory mutation rolls back cancellation changes', async () => {
  const productId = new ObjectId();
  const order = makeOrder(new ObjectId(), { status: 'ready_for_delivery' }, productId);
  const payment = makePayment(order);
  const harness = createHarness({ orders: [order], payments: [payment] });

  await assert.rejects(
    harness.service.updateStatus(harness.managerId, order._id!, 'cancelled'),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );
  assert.equal(harness.orderRecords[0].status, 'ready_for_delivery');
  assert.equal(harness.paymentRecords[0].status, 'pending');
});
