import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PAYMENT_PROVIDERS, PAYMENT_STATUSES } from '../types/database.js';
import {
  productSchema,
  productSearchQuerySchema,
  addToCartSchema,
  updateCartItemSchema,
  checkoutSchema,
  addressSchema,
  addressCreateSchema,
  addressUpdateSchema,
  orderItemSchema,
  orderSchema,
  paymentSchema,
  ImageUrlSchema,
  adminUserListQuerySchema,
  adminPaymentListQuerySchema,
  adminManagerApprovalBodySchema,
  adminUserActiveBodySchema,
  adminRecordIdParamsSchema,
  managerProductCreateSchema,
  managerProductUpdateSchema,
  managerProductListQuerySchema,
  managerProductIdParamsSchema,
  managerStockAdjustmentSchema,
  managerOrderListQuerySchema,
  managerOrderStatusBodySchema,
  geminiChatRequestSchema,
  geminiMealPlanRequestSchema,
  geminiRecommendationRouteSchema,
  geminiShoppingListRequestSchema,
  geminiUnitGuidanceRequestSchema,
} from './schemas.js';

function isValid(
  schema: { safeParse: (input: unknown) => { success: boolean } },
  input: unknown
): boolean {
  return schema.safeParse(input).success;
}

test('productSchema rejects NaN and Infinity prices', () => {
  const base = {
    name: 'Apple',
    slug: 'apple',
    price: 1,
    stock: 10,
    unit: 'piece' as const,
    storeId: '000000000000000000000000',
    images: ['https://cdn.example.com/a.png'],
    isActive: true,
    isFeatured: false,
  };
  assert.equal(isValid(productSchema, { ...base, price: NaN }), false);
  assert.equal(isValid(productSchema, { ...base, price: Infinity }), false);
  assert.equal(isValid(productSchema, { ...base, price: -Infinity }), false);
  assert.equal(isValid(productSchema, { ...base, price: 1.99 }), true);
});

test('productSchema rejects NaN and Infinity comparePrice/discountPrice/weight', () => {
  const base = {
    name: 'Apple',
    slug: 'apple',
    price: 10,
    stock: 10,
    unit: 'piece' as const,
    storeId: '000000000000000000000000',
    images: ['https://cdn.example.com/a.png'],
    isActive: true,
    isFeatured: false,
  };
  assert.equal(isValid(productSchema, { ...base, comparePrice: NaN }), false);
  assert.equal(isValid(productSchema, { ...base, comparePrice: Infinity }), false);
  assert.equal(isValid(productSchema, { ...base, discountPrice: NaN }), false);
  assert.equal(isValid(productSchema, { ...base, discountPrice: Infinity }), false);
  assert.equal(isValid(productSchema, { ...base, weight: NaN }), false);
  assert.equal(isValid(productSchema, { ...base, weight: Infinity }), false);
  assert.equal(isValid(productSchema, { ...base, weight: 0.2 }), true);
});

test('product monetary and inventory boundaries are validated', () => {
  const base = {
    name: 'Apple',
    slug: 'apple',
    price: 10,
    stock: 10,
    unit: 'piece' as const,
    storeId: '000000000000000000000000',
    images: ['https://cdn.example.com/a.png'],
    isActive: true,
    isFeatured: false,
  };
  assert.equal(isValid(productSchema, { ...base, price: 1.005 }), false);
  assert.equal(isValid(productSchema, { ...base, price: 1 }), true);
  assert.equal(isValid(productSchema, { ...base, price: 10, comparePrice: 9 }), false);
  assert.equal(isValid(productSchema, { ...base, price: 10, comparePrice: 10 }), true);
  assert.equal(isValid(productSchema, { ...base, stock: 1.5 }), false);
  assert.equal(isValid(productSchema, { ...base, stock: Number.MAX_SAFE_INTEGER }), true);
  assert.equal(isValid(productSchema, { ...base, stock: Number.MAX_SAFE_INTEGER + 1 }), false);
});

test('productSchema still rejects discountPrice above price and non-HTTP(S) images', () => {
  const base = {
    name: 'Apple',
    slug: 'apple',
    price: 10,
    stock: 10,
    unit: 'piece' as const,
    storeId: '000000000000000000000000',
    images: ['https://cdn.example.com/a.png'],
    isActive: true,
    isFeatured: false,
  };
  assert.equal(isValid(productSchema, { ...base, discountPrice: 11 }), false);
  assert.equal(isValid(productSchema, { ...base, images: ['data:image/png;base64,abc'] }), false);
  assert.equal(isValid(productSchema, { ...base, images: ['/local/path.png'] }), false);
});

test('product schemas require one to five image URLs', () => {
  const product = {
    name: 'Apple',
    slug: 'apple',
    price: 10,
    stock: 5,
    unit: 'kg',
    fixedCategorySlug: 'fruits',
    fixedSubcategorySlug: 'fresh-fruits',
    images: ['https://cdn.example.com/apple.png'],
    isActive: true,
    isFeatured: false,
  };
  assert.equal(isValid(productSchema, { ...product, storeId: '000000000000000000000000' }), true);
  assert.equal(
    isValid(productSchema, {
      ...product,
      images: [],
      storeId: '000000000000000000000000',
    }),
    false
  );
  assert.equal(
    isValid(managerProductCreateSchema, {
      ...product,
      images: Array.from({ length: 5 }, (_, index) => `https://cdn.example.com/${index}.png`),
    }),
    true
  );
  assert.equal(
    isValid(managerProductCreateSchema, {
      ...product,
      images: Array.from({ length: 6 }, (_, index) => `https://cdn.example.com/${index}.png`),
    }),
    false
  );
  assert.equal(isValid(managerProductUpdateSchema, { images: [] }), false);
  assert.equal(
    isValid(managerProductUpdateSchema, {
      images: Array.from({ length: 6 }, (_, index) => `https://cdn.example.com/${index}.png`),
    }),
    false
  );
});

test('orderItemSchema rejects NaN and Infinity price/total', () => {
  const base = {
    productId: '000000000000000000000000',
    name: 'Apple',
    slug: 'apple',
    quantity: 1,
    price: 1,
    total: 1,
  };
  assert.equal(isValid(orderItemSchema, { ...base, price: NaN }), false);
  assert.equal(isValid(orderItemSchema, { ...base, total: Infinity }), false);
  assert.equal(isValid(orderItemSchema, { ...base, price: 1.5 }), true);
});

test('orderSchema rejects NaN and Infinity monetary totals', () => {
  const base = {
    userId: '000000000000000000000000',
    storeId: '000000000000000000000000',
    items: [
      {
        productId: '000000000000000000000000',
        name: 'Apple',
        slug: 'apple',
        quantity: 1,
        price: 1,
        total: 1,
      },
    ],
    subtotal: 1,
    tax: 0.05,
    shippingFee: 5,
    discount: 0,
    total: 6.05,
    status: 'pending' as const,
    paymentStatus: 'pending' as const,
    paymentProvider: 'cod' as const,
    address: {},
  };
  assert.equal(isValid(orderSchema, { ...base, subtotal: NaN }), false);
  assert.equal(isValid(orderSchema, { ...base, tax: Infinity }), false);
  assert.equal(isValid(orderSchema, { ...base, shippingFee: -Infinity }), false);
  assert.equal(isValid(orderSchema, { ...base, discount: NaN }), false);
  assert.equal(isValid(orderSchema, { ...base, total: Infinity }), false);
  assert.equal(isValid(orderSchema, base), true);
});

test('paymentSchema rejects NaN and Infinity amount/storeAmount', () => {
  const base = {
    orderId: '000000000000000000000000',
    userId: '000000000000000000000000',
    storeId: '000000000000000000000000',
    amount: 10,
    currency: 'USD',
    status: 'pending' as const,
    provider: 'cod' as const,
  };
  assert.equal(isValid(paymentSchema, { ...base, amount: NaN }), false);
  assert.equal(isValid(paymentSchema, { ...base, amount: Infinity }), false);
  assert.equal(isValid(paymentSchema, { ...base, storeAmount: NaN }), false);
  assert.equal(isValid(paymentSchema, { ...base, storeAmount: Infinity }), false);
  assert.equal(isValid(paymentSchema, base), true);
});

test('Payment and Order share statuses and providers while retaining COD and legacy references', () => {
  const order = {
    userId: '000000000000000000000000',
    storeId: '000000000000000000000000',
    items: [
      {
        productId: '000000000000000000000000',
        name: 'Apple',
        slug: 'apple',
        quantity: 1,
        price: 1,
        total: 1,
      },
    ],
    subtotal: 1,
    tax: 0,
    shippingFee: 0,
    discount: 0,
    total: 1,
    status: 'pending',
    paymentStatus: 'pending',
    paymentProvider: 'cod',
    address: {},
  };
  const codPayment = {
    orderId: '000000000000000000000000',
    userId: '000000000000000000000000',
    storeId: '000000000000000000000000',
    amount: 1,
    currency: 'USD',
    status: 'pending',
    provider: 'cod',
  };

  assert.equal(isValid(orderSchema, order), true);
  assert.equal(isValid(orderSchema, { ...order, paymentId: '000000000000000000000001' }), true);
  assert.equal(isValid(paymentSchema, codPayment), true);
  assert.equal(isValid(paymentSchema, { ...codPayment, status: 'cancelled' }), false);
  for (const status of PAYMENT_STATUSES) {
    assert.equal(isValid(orderSchema, { ...order, paymentStatus: status }), true);
    assert.equal(isValid(paymentSchema, { ...codPayment, status }), true);
  }
  for (const provider of PAYMENT_PROVIDERS) {
    assert.equal(isValid(orderSchema, { ...order, paymentProvider: provider }), true);
    assert.equal(isValid(paymentSchema, { ...codPayment, provider }), true);
  }
});

test('paymentSchema validates SSLCommerz references and amounts while allowing legacy metadata', () => {
  const base = {
    orderId: '000000000000000000000000',
    userId: '000000000000000000000000',
    storeId: '000000000000000000000000',
    amount: 10,
    currency: 'USD',
    status: 'paid',
    provider: 'sslcommerz',
    transactionId: 'GBtransaction',
    valId: 'validation-id',
    storeAmount: 9.5,
    gatewayResponse: {
      status: 'VALID',
      tran_id: 'GBtransaction',
      val_id: 'validation-id',
      amount: '10.00',
      currency: 'USD',
      store_amount: '9.50',
      legacy_gateway_field: 'retained',
    },
  };

  assert.equal(isValid(paymentSchema, base), true);
  assert.equal(
    isValid(paymentSchema, {
      ...base,
      gatewayResponse: {
        ...base.gatewayResponse,
        card_type: null,
        card_brand: null,
        store_amount: null,
        legacy_null_field: null,
      },
    }),
    true
  );
  assert.equal(
    isValid(paymentSchema, {
      ...base,
      gatewayResponse: { ...base.gatewayResponse, tran_id: 'another-transaction' },
    }),
    false
  );
  assert.equal(
    isValid(paymentSchema, {
      ...base,
      gatewayResponse: { ...base.gatewayResponse, val_id: 'another-validation' },
    }),
    false
  );
  assert.equal(
    isValid(paymentSchema, {
      ...base,
      gatewayResponse: { ...base.gatewayResponse, amount: '10.01' },
    }),
    false
  );
  assert.equal(
    isValid(paymentSchema, {
      ...base,
      gatewayResponse: { ...base.gatewayResponse, currency: 'BDT' },
    }),
    false
  );
  assert.equal(
    isValid(paymentSchema, {
      ...base,
      gatewayResponse: { ...base.gatewayResponse, store_amount: '9.49' },
    }),
    false
  );
});

test('cartItemSchema rejects NaN priceAtAdd', () => {
  assert.equal(
    isValid(addToCartSchema, { productId: '000000000000000000000000', quantity: 1 }),
    true
  );
  assert.equal(isValid(updateCartItemSchema, { quantity: NaN }), false);
  assert.equal(isValid(updateCartItemSchema, { quantity: 0 }), true);
  assert.equal(isValid(updateCartItemSchema, { quantity: 5 }), true);
  assert.equal(isValid(updateCartItemSchema, { quantity: Number.MAX_SAFE_INTEGER }), true);
  assert.equal(isValid(updateCartItemSchema, { quantity: Number.MAX_SAFE_INTEGER + 1 }), false);
});

test('checkoutSchema accepts COD or SSLCommerz with a valid addressId', () => {
  assert.equal(
    isValid(checkoutSchema, { paymentProvider: 'cod', addressId: '000000000000000000000000' }),
    true
  );
  assert.equal(
    isValid(checkoutSchema, {
      paymentProvider: 'sslcommerz',
      addressId: '000000000000000000000000',
    }),
    true
  );
  assert.equal(
    isValid(checkoutSchema, {
      paymentProvider: 'stripe',
      addressId: '000000000000000000000000',
    } as Record<string, unknown>),
    false
  );
  assert.equal(isValid(checkoutSchema, { paymentProvider: 'cod' }), false);
});

test('productSearchQuerySchema rejects non-finite minPrice/maxPrice and bounds limit', () => {
  assert.equal(isValid(productSearchQuerySchema, { page: '1', limit: '20', minPrice: NaN }), false);
  assert.equal(
    isValid(productSearchQuerySchema, { page: '1', limit: '20', maxPrice: Infinity }),
    false
  );
  assert.equal(isValid(productSearchQuerySchema, { page: '0' }), false);
  assert.equal(isValid(productSearchQuerySchema, { limit: '101' }), false);
  assert.equal(isValid(productSearchQuerySchema, {}), true);
  assert.equal(isValid(productSearchQuerySchema, { minPrice: '10', maxPrice: '100' }), true);
});

test('ImageUrlSchema rejects non-HTTP(S) URLs', () => {
  assert.equal(isValid(ImageUrlSchema, 'https://cdn.example.com/img.png'), true);
  assert.equal(isValid(ImageUrlSchema, 'http://cdn.example.com/img.png'), true);
  assert.equal(isValid(ImageUrlSchema, 'data:image/png;base64,abc'), false);
  assert.equal(isValid(ImageUrlSchema, '/local/path.png'), false);
  assert.equal(isValid(ImageUrlSchema, 'blob:https://example.com/x'), false);
  assert.equal(isValid(ImageUrlSchema, '  https://cdn.example.com/img.png  '), false);
});

test('Gemini route schemas validate bounded task inputs and reject client-supplied catalog data', () => {
  assert.equal(
    isValid(geminiChatRequestSchema, { messages: [{ role: 'user', text: 'Need dinner ideas' }] }),
    true
  );
  assert.equal(
    isValid(geminiChatRequestSchema, {
      messages: [
        { role: 'user', text: 'Need dinner ideas' },
        { role: 'assistant', text: 'What ingredients?' },
      ],
    }),
    false
  );
  assert.equal(isValid(geminiRecommendationRouteSchema, { query: 'fresh fruit' }), true);
  assert.equal(
    isValid(geminiRecommendationRouteSchema, {
      query: 'fresh fruit',
      products: [{ id: 'forged', price: 0.01 }],
    }),
    false
  );
  assert.equal(
    isValid(geminiShoppingListRequestSchema, { items: [{ name: 'Apples', quantity: '2 kg' }] }),
    true
  );
  assert.equal(isValid(geminiMealPlanRequestSchema, { days: 15, servings: 2 }), false);
  assert.equal(
    isValid(geminiUnitGuidanceRequestSchema, {
      productName: 'Flour',
      quantity: 0,
      unit: 'cups',
    }),
    false
  );
});

test('admin user list query validates pagination, role, and explicit status filters', () => {
  assert.deepEqual(
    adminUserListQuerySchema.parse({
      page: '2',
      limit: '50',
      role: 'store_manager',
      isActive: 'false',
      isApproved: 'false',
    }),
    {
      page: 2,
      limit: 50,
      role: 'store_manager',
      isActive: false,
      isApproved: false,
    }
  );
  assert.equal(isValid(adminUserListQuerySchema, { page: '0' }), false);
  assert.equal(isValid(adminUserListQuerySchema, { limit: '101' }), false);
  assert.equal(isValid(adminUserListQuerySchema, { role: 'owner' }), false);
  assert.equal(isValid(adminUserListQuerySchema, { isActive: 'yes' }), false);
  assert.equal(isValid(adminUserListQuerySchema, { adminId: 'forged' }), false);
});

test('admin payment and mutation schemas reject invalid values and identity fields', () => {
  assert.equal(
    isValid(adminPaymentListQuerySchema, {
      page: '1',
      limit: '20',
      status: 'paid',
      provider: 'cod',
    }),
    true
  );
  assert.equal(isValid(adminPaymentListQuerySchema, { status: 'authorized' }), false);
  assert.equal(isValid(adminPaymentListQuerySchema, { provider: 'stripe' }), false);
  assert.equal(isValid(adminManagerApprovalBodySchema, { isApproved: false }), true);
  assert.equal(
    isValid(adminManagerApprovalBodySchema, { isApproved: false, role: 'admin' }),
    false
  );
  assert.equal(isValid(adminUserActiveBodySchema, { isActive: false }), true);
  assert.equal(isValid(adminUserActiveBodySchema, { isActive: 'false' }), false);
  assert.equal(isValid(adminRecordIdParamsSchema, { id: 'not-an-object-id' }), false);
});

test('manager product schemas enforce store-derived ownership and HTTP(S) images', () => {
  const product = {
    name: 'Apple',
    slug: 'apple',
    price: 10,
    stock: 5,
    unit: 'kg',
    fixedCategorySlug: 'fruits',
    fixedSubcategorySlug: 'fresh-fruits',
    images: ['https://cdn.example.com/apple.png'],
    isActive: true,
    isFeatured: false,
  };
  assert.equal(isValid(managerProductCreateSchema, product), true);
  assert.equal(
    isValid(managerProductCreateSchema, {
      ...product,
      storeId: '000000000000000000000001',
    }),
    false
  );
  assert.equal(
    isValid(managerProductCreateSchema, {
      ...product,
      images: ['data:image/png;base64,abc'],
    }),
    false
  );
  assert.equal(isValid(managerProductCreateSchema, { ...product, discountPrice: 11 }), false);
  assert.equal(isValid(managerProductCreateSchema, { ...product, stock: 1.5 }), false);

  assert.equal(isValid(managerProductUpdateSchema, { name: 'New name' }), true);
  assert.equal(isValid(managerProductUpdateSchema, {}), false);
  assert.equal(isValid(managerProductUpdateSchema, { stock: 12 }), false);
  assert.equal(
    isValid(managerProductUpdateSchema, {
      name: 'New name',
      storeId: '000000000000000000000001',
    }),
    false
  );
});

test('manager product queries and stock adjustments validate bounds and filters', () => {
  const parsed = managerProductListQuerySchema.parse({
    page: '2',
    limit: '10',
    isActive: 'false',
    isFeatured: 'true',
  });
  assert.equal(parsed.page, 2);
  assert.equal(parsed.isActive, false);
  assert.equal(parsed.isFeatured, true);

  assert.equal(isValid(managerProductListQuerySchema, { limit: '101' }), false);
  assert.equal(isValid(managerProductListQuerySchema, { minPrice: '20', maxPrice: '10' }), false);
  assert.equal(isValid(managerProductListQuerySchema, { minStock: '9007199254740992' }), false);
  assert.equal(
    isValid(managerProductListQuerySchema, { storeId: '000000000000000000000001' }),
    false
  );
  assert.equal(isValid(managerProductIdParamsSchema, { id: 'invalid' }), false);
  assert.equal(isValid(managerStockAdjustmentSchema, { adjustment: -3 }), true);
  assert.equal(isValid(managerStockAdjustmentSchema, { adjustment: 0 }), false);
  assert.equal(isValid(managerStockAdjustmentSchema, { adjustment: 1.5 }), false);
  assert.equal(
    isValid(managerStockAdjustmentSchema, {
      adjustment: 1,
      storeId: '000000000000000000000001',
    }),
    false
  );
});

test('manager order filters validate pagination and never accept a client store ID', () => {
  const parsed = managerOrderListQuerySchema.parse({
    page: '2',
    limit: '10',
    orderId: '000000000000000000000001',
    status: 'processing',
    paymentStatus: 'pending',
    paymentProvider: 'cod',
  });
  assert.equal(parsed.page, 2);
  assert.equal(parsed.status, 'processing');
  assert.equal(parsed.paymentProvider, 'cod');
  assert.equal(isValid(managerOrderListQuerySchema, { limit: '101' }), false);
  assert.equal(isValid(managerOrderListQuerySchema, { status: 'unknown' }), false);
  assert.equal(
    isValid(managerOrderListQuerySchema, { storeId: '000000000000000000000001' }),
    false
  );
  assert.equal(isValid(managerOrderListQuerySchema, { orderId: 'not-an-object-id' }), false);

  assert.equal(isValid(managerOrderStatusBodySchema, { status: 'confirmed' }), true);
  assert.equal(isValid(managerOrderStatusBodySchema, { status: 'cancelled' }), true);
  assert.equal(isValid(managerOrderStatusBodySchema, { status: 'pending' }), false);
  assert.equal(
    isValid(managerOrderStatusBodySchema, {
      status: 'delivered',
      storeId: '000000000000000000000001',
    }),
    false
  );
});

test('addressSchema no longer requires or trusts a client-provided userId', () => {
  const base = {
    label: 'home' as const,
    firstName: 'Jane',
    lastName: 'Doe',
    street: '1 Main St',
    city: 'Springfield',
    state: 'IL',
    zipCode: '62701',
    country: 'US',
    phone: '555-0100',
  };
  // A client-supplied userId is stripped (schema is strict and has no userId field).
  const withUserId = { ...base, userId: '000000000000000000000000', role: 'admin' };
  // A client-supplied userId/role is rejected (schema is strict; unknown keys are not accepted).
  assert.equal(isValid(addressSchema, withUserId), false);
  // isDefault defaults to false for a valid address.
  const parsed = addressSchema.safeParse(base);
  assert.equal(parsed.success, true);
  assert.equal((parsed.data as { isDefault: boolean }).isDefault, false);
  // Missing required fields are rejected.
  assert.equal(isValid(addressSchema, { ...base, firstName: '' }), false);
  assert.equal(
    isValid(addressSchema, { ...base, label: 'invalid' } as Record<string, unknown>),
    false
  );
  // A valid address without userId passes.
  assert.equal(isValid(addressSchema, base), true);
});

test('addressCreateSchema and addressUpdateSchema remain session-bound (no userId)', () => {
  const base = {
    label: 'home' as const,
    firstName: 'Jane',
    lastName: 'Doe',
    street: '1 Main St',
    city: 'Springfield',
    state: 'IL',
    zipCode: '62701',
    country: 'US',
    phone: '555-0100',
  };
  assert.equal(isValid(addressCreateSchema, base), true);
  assert.equal(isValid(addressCreateSchema, { ...base, isDefault: true }), true);
  assert.equal(isValid(addressUpdateSchema, { firstName: 'Jane' }), true);
  assert.equal(isValid(addressUpdateSchema, {}), false);
  // A client-supplied userId is rejected by the strict schema (userId is session-bound, never client-provided).
  assert.equal(
    isValid(addressCreateSchema, { ...base, userId: '000000000000000000000000' }),
    false
  );
  assert.equal(
    isValid(addressUpdateSchema, { ...base, userId: '000000000000000000000000' }),
    false
  );
  assert.equal(isValid(addressCreateSchema, { ...base, firstName: '   ' }), false);
  assert.equal(isValid(addressCreateSchema, { ...base, phone: ' 555-0100 ' }), true);
});
