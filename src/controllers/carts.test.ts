import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import {
  addItemToCart,
  clearCart,
  getUserCart,
  removeItemFromCart,
  updateItemQuantity,
} from '../services/cartService.js';
import { createCartsController } from '../controllers/carts.js';

interface MockResponse {
  statusCode: number;
  body: unknown;
  status(code: number): MockResponse;
  json(data: unknown): MockResponse;
}

function mockResponse(): MockResponse {
  const res: MockResponse = {
    statusCode: 200,
    body: undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(data: unknown) {
      this.body = data;
      return this;
    },
  };
  return res;
}

const customerProfileId = new ObjectId();
const productId = new ObjectId();

function makeRequest(
  profileId: ObjectId,
  body: unknown,
  params: Record<string, string> = {}
): Request {
  return {
    profile: { _id: profileId, role: 'customer' },
    body,
    params,
  } as unknown as Request;
}

test('cartsController.getCart returns the session customer cart', async () => {
  const cart = { _id: new ObjectId(), userId: customerProfileId, items: [], updatedAt: new Date() };
  let receivedUserId: unknown = undefined;
  const getCart = mock.fn(async (userId: ObjectId) => {
    receivedUserId = userId;
    return cart;
  }) as unknown as typeof getUserCart;

  const { getCart: getCartCtrl } = createCartsController({ getUserCart: getCart });

  const res = mockResponse();
  await getCartCtrl(makeRequest(customerProfileId, null), res as unknown as Response);

  assert.equal(res.statusCode, 200);
  assert.deepEqual((res.body as { data: unknown }).data, cart);
  assert.equal((receivedUserId as ObjectId).toHexString(), customerProfileId.toHexString());
});

test('cartsController.addItem derives userId from the session, never the body', async () => {
  const added = {
    cart: { _id: new ObjectId(), userId: customerProfileId, items: [], updatedAt: new Date() },
    item: { productId, quantity: 2, priceAtAdd: 9.99 },
  };
  let receivedUserId: unknown = undefined;
  let receivedProductId: unknown = undefined;
  let receivedQuantity: unknown = undefined;
  const add = mock.fn(async (userId: ObjectId, productIdArg: ObjectId, quantity: number) => {
    receivedUserId = userId;
    receivedProductId = productIdArg;
    receivedQuantity = quantity;
    return added;
  }) as unknown as typeof addItemToCart;

  const { addItem: addItemCtrl } = createCartsController({ addItemToCart: add });

  // The body contains a forged userId and price; both must be ignored.
  const res = mockResponse();
  await addItemCtrl(
    makeRequest(customerProfileId, {
      userId: '000000000000000000000000',
      productId: productId.toHexString(),
      quantity: 2,
      priceAtAdd: 0.01,
    }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 201);
  assert.equal((res.body as { success: boolean }).success, true);
  assert.equal(String(receivedUserId), customerProfileId.toHexString());
  assert.equal(String(receivedProductId), productId.toHexString());
  assert.equal(receivedQuantity, 2);
});

test('cartsController.updateItem updates quantity by session customer and productId param', async () => {
  const updated = {
    cart: { _id: new ObjectId(), userId: customerProfileId, items: [], updatedAt: new Date() },
    item: { productId, quantity: 5, priceAtAdd: 9.99 },
  };
  let receivedUserId: unknown = undefined;
  let receivedProductId: unknown = undefined;
  let receivedQuantity: unknown = undefined;
  const update = mock.fn(async (userId: ObjectId, productIdArg: ObjectId, quantity: number) => {
    receivedUserId = userId;
    receivedProductId = productIdArg;
    receivedQuantity = quantity;
    return updated;
  }) as unknown as typeof updateItemQuantity;

  const { updateItem: updateItemCtrl } = createCartsController({ updateItemQuantity: update });

  const res = mockResponse();
  await updateItemCtrl(
    makeRequest(customerProfileId, { quantity: 5 }, { itemId: productId.toHexString() }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 200);
  assert.equal(String(receivedUserId), customerProfileId.toHexString());
  assert.equal(String(receivedProductId), productId.toHexString());
  assert.equal(receivedQuantity, 5);
});

test('cartsController.removeItem removes an item by productId param', async () => {
  const cart = { _id: new ObjectId(), userId: customerProfileId, items: [], updatedAt: new Date() };
  let receivedUserId: unknown = undefined;
  let receivedProductId: unknown = undefined;
  const remove = mock.fn(async (userId: ObjectId, productIdArg: ObjectId) => {
    receivedUserId = userId;
    receivedProductId = productIdArg;
    return cart;
  }) as unknown as typeof removeItemFromCart;

  const { removeItem: removeItemCtrl } = createCartsController({ removeItemFromCart: remove });

  const res = mockResponse();
  await removeItemCtrl(
    makeRequest(customerProfileId, null, { itemId: productId.toHexString() }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 200);
  assert.equal(String(receivedUserId), customerProfileId.toHexString());
  assert.equal(String(receivedProductId), productId.toHexString());
});

test('cartsController.clearCart clears the session customer cart', async () => {
  let receivedUserId: unknown = undefined;
  const clear = mock.fn(async (userId: ObjectId) => {
    receivedUserId = userId;
    return true;
  }) as unknown as typeof clearCart;

  const { clearCart: clearCartCtrl } = createCartsController({ clearCart: clear });

  const res = mockResponse();
  await clearCartCtrl(makeRequest(customerProfileId, null), res as unknown as Response);

  assert.equal(res.statusCode, 200);
  assert.deepEqual((res.body as { data: { cleared: boolean } }).data, { cleared: true });
  assert.equal(String(receivedUserId), customerProfileId.toHexString());
});
