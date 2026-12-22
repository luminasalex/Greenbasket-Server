import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import type { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { retryPayment } from '../services/paymentService.js';
import { createPaymentsController } from './payments.js';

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

test('paymentsController.retry uses the session profile and the order ID from the route', async () => {
  const profileId = new ObjectId();
  const orderId = new ObjectId();
  let receivedOrderId: ObjectId | string | undefined;
  let receivedUserId: ObjectId | undefined;
  const retry = mock.fn(async (id: ObjectId | string, userId: ObjectId) => {
    receivedOrderId = id;
    receivedUserId = userId;
    return { _id: new ObjectId(), orderId, userId, status: 'pending' };
  }) as unknown as typeof retryPayment;
  const controller = createPaymentsController({ retryPayment: retry });

  const res = mockResponse();
  await controller.retry(
    {
      params: { id: orderId.toHexString() },
      body: { userId: new ObjectId().toHexString(), amount: 0.01 },
      profile: { _id: profileId, role: 'customer' },
    } as unknown as Request,
    res as unknown as Response
  );

  assert.equal(res.statusCode, 201);
  assert.equal((res.body as { success: boolean }).success, true);
  assert.equal(String(receivedOrderId), orderId.toHexString());
  assert.ok(receivedUserId?.equals(profileId));
});
