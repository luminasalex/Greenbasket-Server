import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { Order, Payment } from '../types/database.js';
import { ServiceError } from './serviceError.js';
import {
  createPaymentService,
  PaymentRetryStore,
  PaymentRetryTransaction,
} from './paymentService.js';

function createOrder(overrides: Partial<Order> = {}): Order {
  return {
    _id: new ObjectId(),
    userId: new ObjectId(),
    storeId: new ObjectId(),
    items: [],
    subtotal: 10,
    tax: 0.5,
    shippingFee: 5,
    discount: 0,
    total: 15.5,
    status: 'pending',
    paymentStatus: 'failed',
    paymentProvider: 'sslcommerz',
    address: {},
    createdAt: new Date('2026-12-20T00:00:00.000Z'),
    updatedAt: new Date('2026-12-20T00:00:00.000Z'),
    ...overrides,
  };
}

function createPayment(order: Order, status: Payment['status']): Payment {
  return {
    _id: new ObjectId(),
    orderId: order._id!,
    userId: order.userId,
    storeId: order.storeId,
    amount: order.total,
    currency: 'USD',
    status,
    provider: 'sslcommerz',
    createdAt: new Date('2026-12-20T00:00:00.000Z'),
    updatedAt: new Date('2026-12-20T00:00:00.000Z'),
  };
}

function createFakeStore(order: Order, initialPayments: Payment[] = []) {
  let currentOrder = order;
  const paymentRecords = [...initialPayments];
  const store: PaymentRetryStore = {
    async withTransaction<T>(work: (transaction: PaymentRetryTransaction) => Promise<T>) {
      const previousOrder = currentOrder;
      const previousPayments = [...paymentRecords];
      const transaction: PaymentRetryTransaction = {
        async findOrder(orderId, userId) {
          if (currentOrder._id?.equals(orderId) && currentOrder.userId.equals(userId)) {
            return currentOrder;
          }
          return null;
        },
        async findActivePayment(orderId) {
          return (
            paymentRecords.find(
              (payment) =>
                payment.orderId.equals(orderId) &&
                payment.provider === 'sslcommerz' &&
                payment.status === 'pending'
            ) ?? null
          );
        },
        async insertPayment(payment) {
          const _id = new ObjectId();
          paymentRecords.push({ ...payment, _id });
          return _id;
        },
        async linkOrderPayment(expectedOrder, paymentId, updatedAt) {
          const expectedPaymentId = expectedOrder.paymentId;
          const currentPaymentId = currentOrder.paymentId;
          const paymentPointerMatches = expectedPaymentId
            ? currentPaymentId?.equals(expectedPaymentId) === true
            : currentPaymentId === undefined;
          if (
            !currentOrder._id?.equals(expectedOrder._id!) ||
            !currentOrder.userId.equals(expectedOrder.userId) ||
            !paymentPointerMatches
          ) {
            return false;
          }
          currentOrder = {
            ...currentOrder,
            paymentId,
            paymentStatus: 'pending',
            updatedAt,
          };
          return true;
        },
      };

      try {
        return await work(transaction);
      } catch (error) {
        currentOrder = previousOrder;
        paymentRecords.splice(0, paymentRecords.length, ...previousPayments);
        throw error;
      }
    },
  };

  return {
    store,
    getOrder: () => currentOrder,
    getPayments: () => paymentRecords,
  };
}

function createService(store: PaymentRetryStore) {
  return createPaymentService({
    store,
    ensureCustomer: async () => undefined,
    now: () => new Date('2026-12-22T00:00:00.000Z'),
  });
}

test('retry creates a fresh attempt and preserves the failed payment history', async () => {
  const failedOrder = createOrder();
  const failedAttempt = createPayment(failedOrder, 'failed');
  failedOrder.paymentId = failedAttempt._id;
  const fake = createFakeStore(failedOrder, [failedAttempt]);
  const service = createService(fake.store);

  const attempt = await service.retryPayment(failedOrder._id!, failedOrder.userId);

  assert.equal(attempt.status, 'pending');
  assert.equal(attempt.provider, 'sslcommerz');
  assert.equal(attempt.amount, failedOrder.total);
  assert.ok(attempt.orderId.equals(failedOrder._id!));
  assert.ok(attempt.userId.equals(failedOrder.userId));
  assert.ok(attempt.storeId.equals(failedOrder.storeId));
  assert.equal(fake.getPayments().length, 2);
  assert.deepEqual(fake.getPayments()[0], failedAttempt);
  assert.ok(fake.getOrder().paymentId?.equals(attempt._id!));
  assert.equal(fake.getOrder().paymentStatus, 'pending');
});

test('retry rejects an existing active attempt without creating another', async () => {
  const order = createOrder({ paymentStatus: 'pending' });
  const activeAttempt = createPayment(order, 'pending');
  order.paymentId = activeAttempt._id;
  const fake = createFakeStore(order, [activeAttempt]);
  const service = createService(fake.store);

  await assert.rejects(
    service.retryPayment(order._id!, order.userId),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );
  assert.equal(fake.getPayments().length, 1);
});

test('retry rejects orders that are not owned, unpaid, active, and SSLCommerz eligible', async () => {
  const userId = new ObjectId();
  const validOrder = createOrder({ userId });
  const cases: Array<{ name: string; order: Order; callerId: ObjectId; expectedStatus: number }> = [
    {
      name: "another customer's order",
      order: validOrder,
      callerId: new ObjectId(),
      expectedStatus: 404,
    },
    {
      name: 'a paid order',
      order: createOrder({ userId, paymentStatus: 'paid' }),
      callerId: userId,
      expectedStatus: 409,
    },
    {
      name: 'a cancelled order',
      order: createOrder({ userId, status: 'cancelled' }),
      callerId: userId,
      expectedStatus: 409,
    },
    {
      name: 'a COD order',
      order: createOrder({ userId, paymentProvider: 'cod' }),
      callerId: userId,
      expectedStatus: 409,
    },
    {
      name: 'an order with an invalid amount',
      order: createOrder({ userId, total: Number.NaN }),
      callerId: userId,
      expectedStatus: 409,
    },
  ];

  for (const invalidCase of cases) {
    const fake = createFakeStore(invalidCase.order);
    const service = createService(fake.store);
    await assert.rejects(
      service.retryPayment(invalidCase.order._id!, invalidCase.callerId),
      (error: unknown) =>
        error instanceof ServiceError && error.statusCode === invalidCase.expectedStatus,
      invalidCase.name
    );
    assert.equal(fake.getPayments().length, 0, invalidCase.name);
  }
});
