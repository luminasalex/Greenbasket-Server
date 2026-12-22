import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { ObjectId } from 'mongodb';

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
const orderId = new ObjectId();

function makeRequest(profileId: ObjectId, params: Record<string, string> = {}): Request {
  return {
    profile: { _id: profileId, role: 'customer' },
    params,
  } as unknown as Request;
}

test('ordersController.listOrders returns the session customer orders', async () => {
  const orders = [{ _id: orderId, userId: customerProfileId, status: 'delivered', total: 42.5 }];
  let receivedUserId: unknown = undefined;
  const getOrdersByUser = mock.fn(async (userId: ObjectId) => {
    receivedUserId = userId;
    return orders;
  });

  await mock.module('../services/orderService.js', { namedExports: { getOrdersByUser } });
  const { ordersController } = await import('../controllers/orders.js');

  const res = mockResponse();
  await ordersController.listOrders(makeRequest(customerProfileId), res as unknown as Response);

  assert.equal(res.statusCode, 200);
  assert.deepEqual((res.body as { data: unknown }).data, orders);
  assert.equal((receivedUserId as ObjectId).toHexString(), customerProfileId.toHexString());
});

test('ordersController.getOrder returns 404 for an order that does not belong to the customer', async () => {
  let receivedUserId: unknown = undefined;
  let receivedOrderId: unknown = undefined;
  const getOrderById = mock.fn(async (orderIdArg: ObjectId, userId: ObjectId) => {
    receivedOrderId = orderIdArg;
    receivedUserId = userId;
    return null;
  });

  await mock.module('../services/orderService.js', { namedExports: { getOrderById } });
  const { ordersController } = await import('../controllers/orders.js');

  const res = mockResponse();
  await ordersController.getOrder(
    makeRequest(customerProfileId, { id: orderId.toHexString() }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 404);
  assert.equal((res.body as { success: boolean }).success, false);
  assert.equal((receivedOrderId as ObjectId).toHexString(), orderId.toHexString());
  assert.equal((receivedUserId as ObjectId).toHexString(), customerProfileId.toHexString());
});

test('ordersController.cancelOrder cancels an eligible order', async () => {
  const cancelled = { success: true, order: { _id: orderId, status: 'cancelled' }, refundedItems: [] };
  let receivedUserId: unknown = undefined;
  let receivedOrderId: unknown = undefined;
  const cancelOrder = mock.fn(async (orderIdArg: ObjectId, userId: ObjectId) => {
    receivedOrderId = orderIdArg;
    receivedUserId = userId;
    return cancelled;
  });

  await mock.module('../services/orderService.js', { namedExports: { cancelOrder } });
  const { ordersController } = await import('../controllers/orders.js');

  const res = mockResponse();
  await ordersController.cancelOrder(
    makeRequest(customerProfileId, { id: orderId.toHexString() }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 200);
  assert.deepEqual((res.body as { data: unknown }).data, cancelled);
  assert.equal((receivedOrderId as ObjectId).toHexString(), orderId.toHexString());
  assert.equal((receivedUserId as ObjectId).toHexString(), customerProfileId.toHexString());
});
