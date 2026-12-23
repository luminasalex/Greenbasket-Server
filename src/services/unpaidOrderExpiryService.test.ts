import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { Order, Payment } from '../types/database.js';
import {
  UnpaidOrderExpiryStore,
  UnpaidOrderExpiryTransaction,
  createUnpaidOrderExpiryService,
} from './unpaidOrderExpiryService.js';

const now = new Date('2026-12-23T12:00:00.000Z');

function makeOrder(
  productId: ObjectId,
  overrides: Partial<Order> = {},
): Order {
  const storeId = new ObjectId();
  const orderId = new ObjectId();
  return {
    _id: orderId,
    userId: new ObjectId(),
    storeId,
    items: [{ productId, name: 'Apples', slug: 'apples', quantity: 2, price: 5, total: 10 }],
    subtotal: 10,
    tax: 0.5,
    shippingFee: 5,
    discount: 0,
    total: 15.5,
    status: 'pending',
    paymentStatus: 'pending',
    paymentProvider: 'sslcommerz',
    paymentId: new ObjectId(),
    address: {},
    createdAt: new Date('2026-12-23T10:00:00.000Z'),
    updatedAt: new Date('2026-12-23T10:00:00.000Z'),
    ...overrides,
  };
}

function makePayment(order: Order): Payment {
  return {
    _id: order.paymentId,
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

function makeStore(options: {
  orders: Order[];
  payments: Payment[];
  stocks: Map<string, number>;
  afterListing?: () => void;
}): UnpaidOrderExpiryStore {
  return {
    async findExpiredOrderIds(cutoff, limit) {
      const ids = options.orders
        .filter(
          (order) =>
            order.createdAt <= cutoff &&
            order.paymentProvider === 'sslcommerz' &&
            order.paymentStatus !== 'paid' &&
            !['cancelled', 'delivered'].includes(order.status),
        )
        .slice(0, limit)
        .map((order) => order._id!);
      options.afterListing?.();
      return ids;
    },
    async withTransaction<T>(work: (transaction: UnpaidOrderExpiryTransaction) => Promise<T>) {
      const transaction: UnpaidOrderExpiryTransaction = {
        async findExpiredOrder(orderId, cutoff) {
          return (
            options.orders.find(
              (order) =>
                order._id?.equals(orderId) &&
                order.createdAt <= cutoff &&
                order.paymentProvider === 'sslcommerz' &&
                order.paymentStatus !== 'paid' &&
                !['cancelled', 'delivered'].includes(order.status),
            ) ?? null
          );
        },
        async cancelExpiredOrder(order, updatedAt) {
          const current = options.orders.find(
            (candidate) =>
              candidate._id?.equals(order._id!) &&
              candidate.status === order.status &&
              candidate.paymentStatus === order.paymentStatus,
          );
          if (!current) return false;
          current.status = 'cancelled';
          if (current.paymentStatus !== 'refunded') current.paymentStatus = 'failed';
          current.updatedAt = updatedAt;
          return true;
        },
        async failPendingPayments(order, updatedAt) {
          for (const payment of options.payments) {
            if (
              payment.orderId.equals(order._id!) &&
              payment.provider === order.paymentProvider &&
              payment.status === 'pending'
            ) {
              payment.status = 'failed';
              payment.updatedAt = updatedAt;
            }
          }
        },
        async restockProduct(productId, _storeId, quantity) {
          const key = productId.toHexString();
          const stock = options.stocks.get(key);
          if (stock === undefined) return false;
          options.stocks.set(key, stock + quantity);
          return true;
        },
      };
      return work(transaction);
    },
  };
}

test('cancels expired unpaid online orders, preserves COD orders, and restores online stock', async () => {
  const onlineProductId = new ObjectId();
  const codProductId = new ObjectId();
  const onlineOrder = makeOrder(onlineProductId, {
    items: [
      { productId: onlineProductId, name: 'Apples', slug: 'apples', quantity: 1, price: 5, total: 5 },
      { productId: onlineProductId, name: 'Apples', slug: 'apples', quantity: 2, price: 5, total: 10 },
    ],
  });
  const codOrder = makeOrder(codProductId, {
    paymentProvider: 'cod',
    status: 'out_for_delivery',
  });
  const recentOrder = makeOrder(new ObjectId(), {
    createdAt: new Date('2026-12-23T11:30:00.000Z'),
  });
  const paidOrder = makeOrder(new ObjectId(), { paymentStatus: 'paid' });
  const cancelledOrder = makeOrder(new ObjectId(), { status: 'cancelled' });
  const deliveredOrder = makeOrder(new ObjectId(), { status: 'delivered' });
  const orders = [onlineOrder, codOrder, recentOrder, paidOrder, cancelledOrder, deliveredOrder];
  const payments = orders.map(makePayment);
  const stocks = new Map([
    [onlineProductId.toHexString(), 10],
    [codProductId.toHexString(), 3],
  ]);
  const service = createUnpaidOrderExpiryService({
    store: makeStore({ orders, payments, stocks }),
    now: () => now,
  });

  assert.equal(await service.expireUnpaidOrders(), 1);
  assert.equal(onlineOrder.status, 'cancelled');
  assert.equal(onlineOrder.paymentStatus, 'failed');
  assert.equal(codOrder.status, 'out_for_delivery');
  assert.equal(codOrder.paymentStatus, 'pending');
  assert.equal(payments[0]!.status, 'failed');
  assert.equal(payments[1]!.status, 'pending');
  assert.equal(recentOrder.status, 'pending');
  assert.equal(paidOrder.status, 'pending');
  assert.equal(cancelledOrder.status, 'cancelled');
  assert.equal(deliveredOrder.status, 'delivered');
  assert.equal(stocks.get(onlineProductId.toHexString()), 13);
  assert.equal(stocks.get(codProductId.toHexString()), 3);
});

test('rechecks payment state inside the transaction before expiring an order', async () => {
  const productId = new ObjectId();
  const order = makeOrder(productId);
  const payment = makePayment(order);
  const stocks = new Map([[productId.toHexString(), 10]]);
  const service = createUnpaidOrderExpiryService({
    store: makeStore({
      orders: [order],
      payments: [payment],
      stocks,
      afterListing: () => {
        order.paymentStatus = 'paid';
      },
    }),
    now: () => now,
  });

  assert.equal(await service.expireUnpaidOrders(), 0);
  assert.equal(order.status, 'pending');
  assert.equal(payment.status, 'pending');
  assert.equal(stocks.get(productId.toHexString()), 10);
});
