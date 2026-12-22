import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import { Product } from '../types/database.js';
import { INDEXES } from '../db/collections.js';
import { productSchema } from '../validators/schemas.js';
import { ServiceError } from './serviceError.js';
import {
  calculateOrderPrices,
  createPendingCodPayment,
  getCodCancellationUpdates,
  normalizeOrderItems,
  normalizeRefundItems,
  validateCodStoreEligibility,
} from './orderService.js';

function createProduct(
  id: ObjectId,
  storeId: ObjectId,
  price: number,
  discountPrice?: number
): Product {
  const now = new Date();
  return {
    _id: id,
    name: 'Test product',
    slug: `test-${id.toHexString()}`,
    price,
    ...(discountPrice !== undefined ? { discountPrice } : {}),
    stock: 10,
    unit: 'piece',
    storeId,
    images: ['https://images.example.com/product.png'],
    isActive: true,
    isFeatured: false,
    createdAt: now,
    updatedAt: now,
  };
}

test('COD creates one pending unpaid payment record for the order', () => {
  const orderId = new ObjectId();
  const userId = new ObjectId();
  const storeId = new ObjectId();
  const now = new Date('2026-12-22T00:00:00.000Z');
  const payment = createPendingCodPayment(orderId, userId, storeId, 25.5, now);

  assert.deepEqual(payment, {
    orderId,
    userId,
    storeId,
    amount: 25.5,
    currency: 'USD',
    status: 'pending',
    provider: 'cod',
    createdAt: now,
    updatedAt: now,
  });
  assert.throws(
    () => createPendingCodPayment(orderId, userId, storeId, 1.005),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 400
  );
});

test('COD rejects inactive or COD-ineligible stores', () => {
  assert.doesNotThrow(() =>
    validateCodStoreEligibility({
      name: 'Eligible Store',
      isActive: true,
      acceptsCod: true,
    })
  );
  assert.throws(
    () =>
      validateCodStoreEligibility({
        name: 'Closed Store',
        isActive: false,
        acceptsCod: true,
      }),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );
  assert.throws(
    () =>
      validateCodStoreEligibility({
        name: 'Online-only Store',
        isActive: true,
        acceptsCod: false,
      }),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 400
  );
});

test('COD cancellation remains unpaid and duplicate COD payments are constrained', () => {
  assert.deepEqual(getCodCancellationUpdates(), {
    orderPaymentStatus: 'failed',
    paymentStatus: 'failed',
  });

  const codIndex = INDEXES.payments.find(
    (index) =>
      index.options?.unique === true && index.options.partialFilterExpression?.provider === 'cod'
  );
  assert.ok(codIndex);
  assert.deepEqual(codIndex.keys, { orderId: 1, provider: 1 });

  const activeSslIndex = INDEXES.payments.find(
    (index) =>
      index.options?.unique === true &&
      index.options.partialFilterExpression?.provider === 'sslcommerz' &&
      index.options.partialFilterExpression?.status === 'pending'
  );
  assert.ok(activeSslIndex);
  assert.deepEqual(activeSslIndex.keys, { orderId: 1, provider: 1, status: 1 });
  assert.deepEqual(activeSslIndex.options?.partialFilterExpression, {
    provider: 'sslcommerz',
    status: 'pending',
  });
});

test('normalizes duplicate product lines and discards client price fields', () => {
  const productId = new ObjectId();
  const clientItems = [
    { productId, quantity: 1, priceAtAdd: 0 },
    { productId: new ObjectId(productId.toHexString()), quantity: 2, priceAtAdd: 0 },
  ];

  assert.deepEqual(normalizeOrderItems(clientItems), [{ productId, quantity: 3 }]);
});

test('normalizes cancellation refunds without double-restocking duplicate lines', () => {
  const productId = new ObjectId();
  const duplicateLines = [
    { productId, quantity: 2 },
    { productId: new ObjectId(productId.toHexString()), quantity: 3 },
  ];

  assert.deepEqual(normalizeRefundItems(duplicateLines), [{ productId, quantity: 5 }]);
  assert.throws(
    () => normalizeRefundItems([{ productId, quantity: 0 }]),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 400
  );
});

test('calculates totals from database prices and splits items by store', () => {
  const storeOne = new ObjectId();
  const storeTwo = new ObjectId();
  const firstProductId = new ObjectId();
  const secondProductId = new ObjectId();
  const productsById = new Map([
    [firstProductId.toHexString(), createProduct(firstProductId, storeOne, 10)],
    [secondProductId.toHexString(), createProduct(secondProductId, storeTwo, 20)],
  ]);
  const items = [
    { productId: firstProductId, quantity: 1 },
    { productId: secondProductId, quantity: 1 },
  ];

  const result = calculateOrderPrices(items, productsById);

  assert.equal(result.priceCalc.subtotal, 30);
  assert.equal(result.priceCalc.tax, 1.5);
  assert.equal(result.priceCalc.shippingFee, 5);
  assert.equal(result.priceCalc.discount, 0);
  assert.equal(result.itemsByStore.size, 2);
  const storeTotals = [...result.itemsByStore.values()].map(
    (group) => calculateOrderPrices(group.items, productsById).priceCalc.total
  );
  assert.deepEqual(storeTotals, [15.5, 26]);
});

test('rejects invalid quantities before any order calculation', () => {
  assert.throws(
    () => normalizeOrderItems([{ productId: new ObjectId(), quantity: 0 }]),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 400
  );
});

test('applies database discount prices and rejects discounts above the listed price', () => {
  const storeId = new ObjectId();
  const productId = new ObjectId();
  const product = createProduct(productId, storeId, 10, 8);
  const result = calculateOrderPrices(
    [{ productId, quantity: 2 }],
    new Map([[productId.toHexString(), product]])
  );

  assert.deepEqual(result.priceCalc, {
    subtotal: 20,
    tax: 0.8,
    shippingFee: 5,
    discount: 4,
    total: 21.8,
  });

  const productInput = {
    name: 'Test product',
    slug: 'test-product',
    price: 10,
    discountPrice: 8,
    stock: 10,
    unit: 'piece',
    storeId: '507f1f77bcf86cd799439011',
    images: ['https://images.example.com/product.png'],
    isActive: true,
    isFeatured: false,
  };
  assert.equal(productSchema.safeParse(productInput).success, true);
  assert.equal(productSchema.safeParse({ ...productInput, discountPrice: 11 }).success, false);
  assert.equal(
    productSchema.safeParse({
      ...productInput,
      images: ['data:image/png;base64,abc'],
    }).success,
    false
  );
});

test('rejects unavailable stock and invalid stored inventory during price calculation', () => {
  const storeId = new ObjectId();
  const productId = new ObjectId();
  const inactive = createProduct(productId, storeId, 10);
  inactive.isActive = false;
  assert.throws(
    () =>
      calculateOrderPrices(
        [{ productId, quantity: 1 }],
        new Map([[productId.toHexString(), inactive]])
      ),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );

  const lowStock = createProduct(productId, storeId, 10);
  lowStock.stock = 1;
  assert.throws(
    () =>
      calculateOrderPrices(
        [{ productId, quantity: 2 }],
        new Map([[productId.toHexString(), lowStock]])
      ),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );

  const invalidStock = createProduct(productId, storeId, 10);
  invalidStock.stock = -1;
  assert.throws(
    () =>
      calculateOrderPrices(
        [{ productId, quantity: 1 }],
        new Map([[productId.toHexString(), invalidStock]])
      ),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 500
  );
});
