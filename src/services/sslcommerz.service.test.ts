import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { Order, Payment, Profile } from '../types/database.js';
import { ServiceError } from './serviceError.js';
import {
  createSslCommerzService,
  readSslCommerzConfig,
  SslCommerzConfig,
  SslCommerzStore,
  SslCommerzTransaction,
} from './sslcommerz.service.js';

const config: SslCommerzConfig = {
  storeId: 'sandbox-store',
  storePassword: 'sandbox-password',
  successUrl: 'http://localhost:4000/api/payment/success',
  failUrl: 'http://localhost:4000/api/payment/fail',
  cancelUrl: 'http://localhost:4000/api/payment/cancel',
  ipnUrl: 'http://localhost:4000/api/payment/ipn',
};

const userId = new ObjectId();
const orderId = new ObjectId();
const paymentId = new ObjectId();

function createOrder(overrides: Partial<Order> = {}): Order {
  return {
    _id: orderId,
    userId,
    storeId: new ObjectId(),
    items: [],
    subtotal: 10,
    tax: 0.5,
    shippingFee: 5,
    discount: 0,
    total: 15.5,
    status: 'pending',
    paymentStatus: 'pending',
    paymentProvider: 'sslcommerz',
    paymentId,
    address: {
      street: '1 Market Street',
      city: 'Dhaka',
      country: 'Bangladesh',
      phone: '01700000000',
    },
    createdAt: new Date('2026-12-22T00:00:00Z'),
    updatedAt: new Date('2026-12-22T00:00:00Z'),
    ...overrides,
  };
}

function createPayment(order: Order, overrides: Partial<Payment> = {}): Payment {
  return {
    _id: paymentId,
    orderId: order._id!,
    userId: order.userId,
    storeId: order.storeId,
    amount: 15.5,
    currency: 'BDT',
    status: 'pending',
    provider: 'sslcommerz',
    createdAt: new Date('2026-12-22T00:00:00Z'),
    updatedAt: new Date('2026-12-22T00:00:00Z'),
    ...overrides,
  };
}

function createProfile(): Profile {
  return {
    _id: userId,
    betterAuthId: 'auth-user',
    email: 'customer@example.com',
    name: 'Green Basket Customer',
    role: 'customer',
    isActive: true,
    isApproved: true,
    createdAt: new Date('2026-12-22T00:00:00Z'),
    updatedAt: new Date('2026-12-22T00:00:00Z'),
  };
}

function createFakeStore(order = createOrder(), payment = createPayment(order)) {
  let currentOrder = order;
  let currentPayment = payment;
  const store: SslCommerzStore = {
    async findOrder(id, ownerId) {
      return id.equals(currentOrder._id!) && ownerId.equals(currentOrder.userId)
        ? currentOrder
        : null;
    },
    async findPayment(id) {
      return id.equals(currentPayment._id!) ? currentPayment : null;
    },
    async findPaymentByTransactionId(transactionId) {
      return currentPayment.transactionId === transactionId ? currentPayment : null;
    },
    async findOrderForPayment(payment, ownerId) {
      return payment._id?.equals(currentOrder.paymentId!) &&
        payment.orderId.equals(currentOrder._id!) &&
        ownerId.equals(currentOrder.userId)
        ? currentOrder
        : null;
    },
    async assignTransactionId(id, linkedOrderId, ownerId, storeId, transactionId, updatedAt) {
      if (
        !id.equals(currentPayment._id!) ||
        !linkedOrderId.equals(currentOrder._id!) ||
        !ownerId.equals(currentOrder.userId) ||
        !storeId.equals(currentOrder.storeId) ||
        !currentOrder.paymentId?.equals(id) ||
        currentPayment.status !== 'pending' ||
        currentPayment.transactionId ||
        !currentPayment.orderId.equals(linkedOrderId) ||
        !currentPayment.userId.equals(ownerId) ||
        !currentPayment.storeId.equals(storeId)
      ) {
        return false;
      }
      currentPayment = { ...currentPayment, transactionId, currency: 'BDT', updatedAt };
      return true;
    },
    async markPaymentInitiationFailed(
      id,
      linkedOrderId,
      ownerId,
      storeId,
      transactionId,
      updatedAt
    ) {
      if (
        !id.equals(currentPayment._id!) ||
        !linkedOrderId.equals(currentOrder._id!) ||
        !ownerId.equals(currentOrder.userId) ||
        !storeId.equals(currentOrder.storeId) ||
        currentPayment.transactionId !== transactionId ||
        currentPayment.status !== 'pending'
      ) {
        return false;
      }
      currentPayment = { ...currentPayment, status: 'failed', updatedAt };
      currentOrder = { ...currentOrder, paymentStatus: 'failed', updatedAt };
      return true;
    },
    async markPaymentInitiationSucceeded(
      id,
      linkedOrderId,
      ownerId,
      storeId,
      transactionId,
      checkoutUrl,
      updatedAt
    ) {
      if (
        !id.equals(currentPayment._id!) ||
        !linkedOrderId.equals(currentOrder._id!) ||
        !ownerId.equals(currentOrder.userId) ||
        !storeId.equals(currentOrder.storeId) ||
        currentPayment.transactionId !== transactionId ||
        currentPayment.status !== 'pending'
      ) {
        return false;
      }
      currentPayment = {
        ...currentPayment,
        gatewayResponse: {
          initiation_status: 'SUCCESS',
          GatewayPageURL: checkoutUrl,
        },
        updatedAt,
      };
      return true;
    },
    async withTransaction<T>(work: (transaction: SslCommerzTransaction) => Promise<T>) {
      const transaction: SslCommerzTransaction = {
        async findPaymentByTransactionId(transactionId) {
          return currentPayment.transactionId === transactionId ? currentPayment : null;
        },
        async markPaymentPaid(_payment, validated, updatedAt) {
          if (currentPayment.status !== 'pending') return false;
          currentPayment = {
            ...currentPayment,
            status: 'paid',
            valId: validated.validationId,
            cardType: validated.cardType,
            cardBrand: validated.cardBrand,
            storeAmount: validated.storeAmount,
            updatedAt,
          };
          currentOrder = { ...currentOrder, paymentStatus: 'paid', updatedAt };
          if (currentOrder.status === 'pending') {
            currentOrder = { ...currentOrder, status: 'confirmed' };
          }
          return true;
        },
      };
      return work(transaction);
    },
  };

  return {
    store,
    getOrder: () => currentOrder,
    getPayment: () => currentPayment,
  };
}

function createFetcher(body: unknown, calls: Array<{ url: string; init?: RequestInit }> = []) {
  const fetcher: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };
  return fetcher;
}

test('sandbox configuration rejects missing credentials and invalid callback bases', () => {
  assert.throws(
    () => readSslCommerzConfig({ NODE_ENV: 'test' }),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 503
  );
  assert.throws(
    () =>
      readSslCommerzConfig({
        NODE_ENV: 'production',
        SSLCZ_STORE_ID: 'sandbox-store',
        SSLCZ_STORE_PASS: 'sandbox-password',
         CORS_ORIGIN: 'http://localhost',
         BETTER_AUTH_URL: 'https://api.example.test',
      }),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 503
  );
});

test('sandbox callbacks are built from CORS_ORIGIN and BETTER_AUTH_URL', () => {
  const result = readSslCommerzConfig({
    NODE_ENV: 'development',
    SSLCZ_STORE_ID: 'sandbox-store',
    SSLCZ_STORE_PASS: 'sandbox-password',
    CORS_ORIGIN: 'http://localhost:3000/',
    BETTER_AUTH_URL: 'http://localhost:4000/',
  });

  assert.equal(result.successUrl, 'http://localhost:3000/api/payment/success');
  assert.equal(result.failUrl, 'http://localhost:3000/api/payment/fail');
  assert.equal(result.cancelUrl, 'http://localhost:3000/api/payment/cancel');
  assert.equal(result.ipnUrl, 'http://localhost:4000/api/payments/ipn');
});

test('initiation uses owned pending order data and only contacts the fixed sandbox endpoint', async () => {
  const fake = createFakeStore();
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const service = createSslCommerzService({
    store: fake.store,
    ensureCustomer: async () => createProfile(),
    getConfig: () => config,
    fetch: createFetcher(
      { status: 'SUCCESS', GatewayPageURL: 'https://sandbox.sslcommerz.com/pay/session' },
      calls
    ),
    now: () => new Date('2026-12-22T01:00:00Z'),
    createTransactionId: () => 'GBtesttransaction',
  });

  const result = await service.initiatePayment(orderId, userId);

  assert.equal(result.paymentId, paymentId);
  assert.equal(result.transactionId, 'GBtesttransaction');
  assert.equal(calls[0]?.url, 'https://sandbox.sslcommerz.com/gwprocess/v4/api.php');
  const body = new URLSearchParams(String(calls[0]?.init?.body));
  assert.equal(body.get('store_id'), config.storeId);
  assert.equal(body.get('store_passwd'), config.storePassword);
  assert.equal(body.get('total_amount'), '15.50');
  assert.equal(body.get('currency'), 'BDT');
  assert.equal(body.get('tran_id'), result.transactionId);
  assert.equal(body.get('cus_email'), 'customer@example.com');
  assert.equal(fake.getPayment().transactionId, result.transactionId);
  assert.equal(fake.getPayment().currency, 'BDT');
});

test('initiation upgrades a legacy pending USD payment with no transaction to BDT', async () => {
  const order = createOrder();
  const legacyPayment = createPayment(order, { currency: 'USD' });
  const fake = createFakeStore(order, legacyPayment);
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const service = createSslCommerzService({
    store: fake.store,
    ensureCustomer: async () => createProfile(),
    getConfig: () => config,
    fetch: createFetcher(
      { status: 'SUCCESS', GatewayPageURL: 'https://sandbox.sslcommerz.com/pay/session' },
      calls
    ),
    createTransactionId: () => 'GBlegacytransaction',
  });

  await service.initiatePayment(orderId, userId);

  const body = new URLSearchParams(String(calls[0]?.init?.body));
  assert.equal(body.get('currency'), 'BDT');
  assert.equal(fake.getPayment().currency, 'BDT');
});

test('repeated initiation reuses the saved sandbox session without another gateway request', async () => {
  const fake = createFakeStore();
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const service = createSslCommerzService({
    store: fake.store,
    ensureCustomer: async () => createProfile(),
    getConfig: () => config,
    fetch: createFetcher(
      { status: 'SUCCESS', GatewayPageURL: 'https://sandbox.sslcommerz.com/pay/session' },
      calls
    ),
    createTransactionId: () => 'GBreusedtransaction',
  });

  const first = await service.initiatePayment(orderId, userId);
  const second = await service.initiatePayment(orderId, userId);

  assert.deepEqual(second, first);
  assert.equal(calls.length, 1);
});

test('concurrent initiation permits exactly one gateway request for an order', async () => {
  const fake = createFakeStore();
  const calls: string[] = [];
  const service = createSslCommerzService({
    store: fake.store,
    ensureCustomer: async () => createProfile(),
    getConfig: () => config,
    fetch: async (input) => {
      calls.push(String(input));
      await new Promise((resolve) => setTimeout(resolve, 5));
      return new Response(
        JSON.stringify({
          status: 'SUCCESS',
          GatewayPageURL: 'https://sandbox.sslcommerz.com/pay/session',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } }
      );
    },
    createTransactionId: () => `GBconcurrent${calls.length}`,
  });

  const attempts = await Promise.allSettled([
    service.initiatePayment(orderId, userId),
    service.initiatePayment(orderId, userId),
  ]);
  assert.equal(attempts.filter((attempt) => attempt.status === 'fulfilled').length, 1);
  assert.equal(attempts.filter((attempt) => attempt.status === 'rejected').length, 1);
  assert.equal(calls.length, 1);
  assert.equal(fake.getPayment().status, 'pending');
  assert.ok(fake.getPayment().transactionId);
});

test('ambiguous initiation failure stays pending and cannot be initiated again', async () => {
  const fake = createFakeStore();
  let gatewayCalls = 0;
  const service = createSslCommerzService({
    store: fake.store,
    ensureCustomer: async () => createProfile(),
    getConfig: () => config,
    fetch: async () => {
      gatewayCalls += 1;
      throw new Error('connection lost after request');
    },
    createTransactionId: () => 'GBambiguous',
  });

  await assert.rejects(
    service.initiatePayment(orderId, userId),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 502
  );
  assert.equal(fake.getPayment().status, 'pending');
  assert.equal(fake.getOrder().paymentStatus, 'pending');
  assert.equal(fake.getPayment().transactionId, 'GBambiguous');

  await assert.rejects(
    service.initiatePayment(orderId, userId),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );
  assert.equal(gatewayCalls, 1);
});

test('initiation rejects a gateway URL outside the SSLCommerz sandbox', async () => {
  const fake = createFakeStore();
  const service = createSslCommerzService({
    store: fake.store,
    ensureCustomer: async () => createProfile(),
    getConfig: () => config,
    fetch: createFetcher({ status: 'SUCCESS', GatewayPageURL: 'https://pay.example.test/session' }),
    createTransactionId: () => 'GBtesttransaction',
  });

  await assert.rejects(
    service.initiatePayment(orderId, userId),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 502
  );
});

test('initiation rejects a payment record that does not match the order store', async () => {
  const fake = createFakeStore();
  fake.getPayment().storeId = new ObjectId();
  let gatewayCalls = 0;
  const service = createSslCommerzService({
    store: fake.store,
    ensureCustomer: async () => createProfile(),
    getConfig: () => config,
    fetch: async () => {
      gatewayCalls += 1;
      return new Response('{}', { status: 200 });
    },
    createTransactionId: () => 'GBmismatched',
  });

  await assert.rejects(
    service.initiatePayment(orderId, userId),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );
  assert.equal(gatewayCalls, 0);
});

test('a definite sandbox initiation failure marks the attempt failed for an eligible retry', async () => {
  const fake = createFakeStore();
  const service = createSslCommerzService({
    store: fake.store,
    ensureCustomer: async () => createProfile(),
    getConfig: () => config,
    fetch: createFetcher({ status: 'FAILED', failedreason: 'sandbox rejection' }),
    createTransactionId: () => 'GBtesttransaction',
  });

  await assert.rejects(
    service.initiatePayment(orderId, userId),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 502
  );
  assert.equal(fake.getPayment().status, 'failed');
  assert.equal(fake.getOrder().paymentStatus, 'failed');
});

test('IPN validates the transaction with sandbox and applies payment and order updates once', async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const order = createOrder();
  const assignedFake = createFakeStore(
    order,
    createPayment(order, { transactionId: 'GBtesttransaction' })
  );
  const ipnService = createSslCommerzService({
    store: assignedFake.store,
    ensureCustomer: async () => createProfile(),
    getConfig: () => config,
    fetch: createFetcher(
      {
        status: 'VALID',
        tran_id: 'GBtesttransaction',
        val_id: 'validation-id',
        amount: '15.50',
        currency: 'BDT',
        card_type: 'VISA',
      },
      calls
    ),
    now: () => new Date('2026-12-22T01:00:00Z'),
  });

  const result = await ipnService.handleIpn({
    tran_id: 'GBtesttransaction',
    val_id: 'validation-id',
  });
  const duplicate = await ipnService.handleIpn({
    tran_id: 'GBtesttransaction',
    val_id: 'validation-id',
  });

  assert.deepEqual(result, {
    processed: true,
    status: 'paid',
    transactionId: 'GBtesttransaction',
  });
  assert.equal(duplicate.status, 'already_processed');
  assert.equal(assignedFake.getPayment().status, 'paid');
  assert.equal(assignedFake.getOrder().paymentStatus, 'paid');
  assert.equal(assignedFake.getOrder().status, 'confirmed');
  assert.equal(calls.length, 2);
  assert.match(calls[0]!.url, /^https:\/\/sandbox\.sslcommerz\.com\/validator\//);
});

test('IPN rejects mismatched validation data without changing the payment', async () => {
  const order = createOrder();
  const fake = createFakeStore(order, createPayment(order, { transactionId: 'GBtesttransaction' }));
  const service = createSslCommerzService({
    store: fake.store,
    ensureCustomer: async () => createProfile(),
    getConfig: () => config,
    fetch: createFetcher({
      status: 'VALID',
      tran_id: 'different-transaction',
      val_id: 'validation-id',
      amount: '15.50',
      currency: 'BDT',
    }),
  });

  await assert.rejects(
    service.handleIpn({ tran_id: 'GBtesttransaction', val_id: 'validation-id' }),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 422
  );
  assert.equal(fake.getPayment().status, 'pending');
  assert.equal(fake.getOrder().paymentStatus, 'pending');
});

test('authenticated verification requires both payment ownership and the linked customer order', async () => {
  const order = createOrder();
  const fake = createFakeStore(order, createPayment(order, { transactionId: 'GBtesttransaction' }));
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const service = createSslCommerzService({
    store: fake.store,
    ensureCustomer: async () => createProfile(),
    getConfig: () => config,
    fetch: createFetcher(
      {
        status: 'VALID',
        tran_id: 'GBtesttransaction',
        val_id: 'validation-id',
        amount: '15.50',
        currency: 'BDT',
      },
      calls
    ),
  });

  await assert.rejects(
    service.verifyPayment('GBtesttransaction', 'validation-id', new ObjectId()),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 404
  );
  assert.equal(calls.length, 0);

  fake.getOrder().paymentId = new ObjectId();
  await assert.rejects(
    service.verifyPayment('GBtesttransaction', 'validation-id', userId),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 404
  );
  assert.equal(calls.length, 0);
});
