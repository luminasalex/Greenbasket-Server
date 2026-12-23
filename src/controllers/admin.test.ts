import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { ZodError } from 'zod';
import { createAdminController } from './admin.js';
import adminRouter, { adminAuthorization } from '../routes/admin.js';
import { authenticate } from '../middleware/auth.js';
import { ServiceError } from '../services/serviceError.js';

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

test('admin controller derives requester identity from the authenticated profile', async () => {
  const sessionAdminId = new ObjectId();
  const forgedAdminId = new ObjectId();
  let receivedAdminId: ObjectId | string | undefined;
  let receivedPage: number | undefined;
  const controller = createAdminController({
    listUsers: async (adminId, query) => {
      receivedAdminId = adminId;
      receivedPage = query.page;
      return {
        items: [],
        page: query.page,
        limit: query.limit,
        total: 0,
        totalPages: 0,
      };
    },
  });
  const req = {
    profile: { _id: sessionAdminId, role: 'admin', isActive: true },
    body: { adminId: forgedAdminId.toHexString() },
    query: { page: '2', limit: '5' },
  } as unknown as Request;
  const res = mockResponse();

  await controller.listUsers(req, res as unknown as Response);

  assert.equal(String(receivedAdminId), sessionAdminId.toHexString());
  assert.notEqual(String(receivedAdminId), forgedAdminId.toHexString());
  assert.equal(receivedPage, 2);
  assert.equal(res.statusCode, 200);
});

test('admin mutation controller rejects a forged identity field', async () => {
  const sessionAdminId = new ObjectId();
  const targetId = new ObjectId();
  const controller = createAdminController({
    setUserActive: async () => {
      throw new Error('Mutation should not run for invalid input');
    },
  });
  const req = {
    profile: { _id: sessionAdminId, role: 'admin', isActive: true },
    params: { id: targetId.toHexString() },
    body: { isActive: false, adminId: new ObjectId().toHexString() },
  } as unknown as Request;

  await assert.rejects(
    controller.setUserActive(req, mockResponse() as unknown as Response),
    (error: unknown) => error instanceof ZodError
  );
});

test('admin controller rejects inactive or non-admin session profiles', async () => {
  const controller = createAdminController();
  const profiles = [
    { _id: new ObjectId(), role: 'customer', isActive: true },
    { _id: new ObjectId(), role: 'admin', isActive: false },
  ];

  for (const profile of profiles) {
    await assert.rejects(
      controller.listPayments(
        { profile, query: {} } as unknown as Request,
        mockResponse() as unknown as Response
      ),
      (error: unknown) => error instanceof ServiceError && error.statusCode === 403
    );
  }
});

test('admin router guards every listing and mutation with session authentication and admin RBAC', () => {
  const registered = adminRouter.stack
    .filter((layer) => layer.route)
    .map((layer) => ({
      path: layer.route!.path,
      stack: layer.route!.stack,
    }));

  assert.deepEqual(
    registered.map((route) => route.path),
    [
      '/users',
      '/users/:id/approve',
      '/users/:id/activate',
      '/payments',
      '/payments/:id',
      '/banners',
      '/banners',
      '/banners/:id',
      '/banners/:id',
    ]
  );

  for (const route of registered) {
    assert.equal(route.stack[0]?.handle, authenticate);
    assert.equal(route.stack[1]?.handle, adminAuthorization[1]);
    assert.ok(route.stack.length >= 3);
  }
  assert.equal(registered[5]?.stack.length, 3);
  assert.equal(registered[6]?.stack.length, 4);
  assert.equal(registered[7]?.stack.length, 4);
  assert.equal(registered[8]?.stack.length, 4);
});
