import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { authenticate } from '../middleware/auth.js';
import managerRouter, { approvedManagerAuthorization } from '../routes/manager.js';
import { ServiceError } from '../services/serviceError.js';
import { createManagerOrdersController } from './managerOrders.js';

interface MockResponse {
  statusCode: number;
  body: unknown;
  status(code: number): MockResponse;
  json(data: unknown): MockResponse;
}

function mockResponse(): MockResponse {
  return {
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
}

test('manager orders controller derives identity from the approved session profile', async () => {
  const managerId = new ObjectId();
  const orderId = new ObjectId();
  let receivedManagerId: ObjectId | string | undefined;
  let receivedStatus: string | undefined;
  const controller = createManagerOrdersController({
    updateStatus: async (profileId, id, status) => {
      receivedManagerId = profileId;
      receivedStatus = status;
      return {
        _id: typeof id === 'string' ? new ObjectId(id) : id,
        userId: new ObjectId(),
        storeId: new ObjectId(),
        items: [],
        subtotal: 0,
        tax: 0,
        shippingFee: 0,
        discount: 0,
        total: 0,
        status,
        paymentStatus: 'pending',
        paymentProvider: 'cod',
        address: {},
        createdAt: new Date(),
        updatedAt: new Date(),
      };
    },
  });
  const req = {
    profile: {
      _id: managerId,
      role: 'store_manager',
      isActive: true,
      isApproved: true,
    },
    params: { id: orderId.toHexString() },
    body: { status: 'processing', storeId: new ObjectId().toHexString() },
  } as unknown as Request;

  await assert.rejects(
    controller.updateStatus(req, mockResponse() as unknown as Response),
    (error: unknown) => error instanceof Error && error.name === 'ZodError'
  );
  assert.equal(receivedManagerId, undefined);

  req.body = { status: 'confirmed' };
  const res = mockResponse();
  await controller.updateStatus(req, res as unknown as Response);

  assert.equal(String(receivedManagerId), managerId.toHexString());
  assert.equal(receivedStatus, 'confirmed');
});

test('manager order controller rejects inactive or unapproved profiles before service calls', async () => {
  let calls = 0;
  const controller = createManagerOrdersController({
    listOrders: async () => {
      calls += 1;
      return { orders: [], total: 0, page: 1, totalPages: 0 };
    },
  });

  for (const profile of [
    { _id: new ObjectId(), role: 'store_manager', isActive: true, isApproved: false },
    { _id: new ObjectId(), role: 'store_manager', isActive: false, isApproved: true },
  ]) {
    await assert.rejects(
      controller.list(
        { profile, query: {} } as unknown as Request,
        mockResponse() as unknown as Response
      ),
      (error: unknown) => error instanceof ServiceError && error.statusCode === 403
    );
  }
  assert.equal(calls, 0);
});

test('manager order routes require session authentication and manager approval', () => {
  const registered = managerRouter.stack
    .filter((layer) => layer.route)
    .map((layer) => {
      const route = layer.route!;
      const methods = (route as unknown as { methods: Record<string, boolean> }).methods;
      return {
        path: route.path,
        stack: route.stack,
        method: Object.keys(methods)[0],
      };
    })
    .filter(({ path }) => String(path).startsWith('/orders'));

  assert.deepEqual(
    registered.map(({ method, path }) => `${method} ${path}`),
    ['get /orders', 'get /orders/:id', 'patch /orders/:id/status']
  );
  for (const route of registered) {
    assert.equal(route.stack[0]?.handle, authenticate);
    assert.equal(route.stack[1]?.handle, approvedManagerAuthorization[1]);
    assert.equal(route.stack.length, 4);
  }
});
