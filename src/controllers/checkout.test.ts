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
const addressId = new ObjectId();

function makeRequest(profileId: ObjectId, body: unknown): Request {
  return {
    profile: { _id: profileId, role: 'customer' },
    body,
  } as unknown as Request;
}

test('checkoutController.placeOrder derives userId from the session and forwards the checkout request', async () => {
  const orderId = new ObjectId();
  const paymentId = new ObjectId();
  const createdOrders = [
    { orderId, order: { _id: orderId, status: 'pending', total: 32.5 }, paymentId },
  ];
  let receivedUserId: unknown = undefined;
  let receivedRequest: unknown = undefined;
  const executeCheckout = mock.fn(async (userId: ObjectId, request: { paymentProvider: string; addressId: ObjectId }) => {
    receivedUserId = userId;
    receivedRequest = request;
    return { orders: createdOrders };
  });

  await mock.module('../services/checkoutService.js', { namedExports: { executeCheckout } });
  const { checkoutController } = await import('../controllers/checkout.js');

  // A forged userId in the body must be ignored; the session profile ID is used.
  const res = mockResponse();
  await checkoutController.placeOrder(
    makeRequest(customerProfileId, {
      userId: '000000000000000000000000',
      paymentProvider: 'cod',
      addressId: addressId.toHexString(),
    }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 201);
  assert.equal((res.body as { success: boolean }).success, true);
  assert.deepEqual((res.body as { data: { orders: unknown[] } }).data.orders, createdOrders);

  assert.equal((receivedUserId as ObjectId).toHexString(), customerProfileId.toHexString());
  assert.equal((receivedRequest as { paymentProvider: string; addressId: ObjectId }).paymentProvider, 'cod');
  assert.equal(
    (receivedRequest as { paymentProvider: string; addressId: ObjectId }).addressId.toHexString(),
    addressId.toHexString()
  );
});
