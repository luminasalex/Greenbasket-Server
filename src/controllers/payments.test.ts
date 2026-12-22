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

test('payment initiation and verification use the authenticated profile, not body-supplied identity', async () => {
  const profileId = new ObjectId();
  const orderId = new ObjectId();
  let initiatedFor: ObjectId | undefined;
  let verifiedFor: ObjectId | undefined;
  let receivedOrderId: string | ObjectId | undefined;
  const controller = createPaymentsController({
    initiatePayment: async (id, userId) => {
      receivedOrderId = id;
      initiatedFor = userId;
      return {
        paymentId: new ObjectId(),
        transactionId: 'GBsandboxtransaction',
        checkoutUrl: 'https://sandbox.sslcommerz.com/pay/session',
      };
    },
    verifyPayment: async (_transactionId, _validationId, userId) => {
      verifiedFor = userId;
      return { processed: true, status: 'paid', transactionId: 'GBsandboxtransaction' };
    },
  });

  const profile = { _id: profileId, role: 'customer' };
  const initiateRes = mockResponse();
  await controller.initiate(
    {
      body: { orderId: orderId.toHexString(), userId: new ObjectId().toHexString() },
      profile,
    } as unknown as Request,
    initiateRes as unknown as Response
  );
  const verifyRes = mockResponse();
  await controller.verify(
    {
      body: {
        transactionId: 'GBsandboxtransaction',
        validationId: 'sandbox-validation',
        status: 'failed',
        userId: new ObjectId().toHexString(),
      },
      profile,
    } as unknown as Request,
    verifyRes as unknown as Response
  );

  assert.equal(initiateRes.statusCode, 201);
  assert.equal(String(receivedOrderId), orderId.toHexString());
  assert.ok(initiatedFor?.equals(profileId));
  assert.ok(verifiedFor?.equals(profileId));
  assert.equal((verifyRes.body as { data: { status: string } }).data.status, 'paid');
});

test('gateway success callbacks use server validation while failure and cancel callbacks do not set status', async () => {
  const receivedPayloads: Array<{ tran_id?: unknown; val_id?: unknown }> = [];
  const controller = createPaymentsController({
    handleIpn: async (payload) => {
      receivedPayloads.push(payload);
      return { processed: true, status: 'paid', transactionId: String(payload.tran_id) };
    },
  });

  const successRes = mockResponse();
  await controller.success(
    {
      body: { tran_id: 'GBsandboxtransaction', val_id: 'sandbox-validation', status: 'failed' },
      query: {},
    } as unknown as Request,
    successRes as unknown as Response
  );
  const ipnRes = mockResponse();
  await controller.ipn(
    {
      body: {},
      query: { tran_id: 'GBsandboxtransaction', val_id: 'sandbox-validation', status: 'failed' },
    } as unknown as Request,
    ipnRes as unknown as Response
  );

  const failureRes = mockResponse();
  await controller.failure({} as Request, failureRes as unknown as Response);
  const cancellationRes = mockResponse();
  await controller.cancellation({} as Request, cancellationRes as unknown as Response);

  assert.deepEqual(receivedPayloads, [
    { tran_id: 'GBsandboxtransaction', val_id: 'sandbox-validation' },
    { tran_id: 'GBsandboxtransaction', val_id: 'sandbox-validation' },
  ]);
  assert.equal(failureRes.statusCode, 202);
  assert.equal(cancellationRes.statusCode, 202);
  assert.equal(
    (failureRes.body as { data: { paymentStatus: string } }).data.paymentStatus,
    'unchanged'
  );
  assert.equal(
    (cancellationRes.body as { data: { paymentStatus: string } }).data.paymentStatus,
    'unchanged'
  );
});
