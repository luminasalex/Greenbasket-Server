import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Response } from 'express';

function mockResponse() {
  let statusCode = 200;
  let body: unknown = undefined;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(data: unknown) {
      body = data;
      return this;
    },
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    },
  } as unknown as Response;
  return res;
}

function flush() {
  return Promise.resolve();
}

test('customerOnly.requireCustomer composes authenticate and requireRole("customer")', async () => {
  const { requireCustomer } = await import('../middleware/customerOnly.js');
  assert.equal(requireCustomer.length, 2);
  assert.equal(typeof requireCustomer[0], 'function');
  assert.equal(typeof requireCustomer[1], 'function');
});

test('authenticate returns 401 without a valid Better Auth session', async () => {
  await mock.module('../auth/better-auth.js', () => ({
    getAuth: () => ({ api: { getSession: async () => null } }),
  }));
  const { authenticate } = await import('../middleware/auth.js');

  const req = { headers: {} } as unknown as Request;
  const res = mockResponse();
  const next = mock.fn();

  authenticate(req, res, next);
  await flush();

  assert.equal(res.statusCode, 401);
  assert.equal((res.body as { success: boolean }).success, false);
  assert.equal(next.mock.callCount(), 0);
});

test('authenticate attaches user and session on success', async () => {
  const user = { id: 'user_123', email: 'customer@example.com' };
  const session = { id: 'sess_1', userId: 'user_123' };
  await mock.module('../auth/better-auth.js', () => ({
    getAuth: () => ({ api: { getSession: async () => ({ session, user }) } }),
  }));
  const { authenticate } = await import('../middleware/auth.js');

  const req = { headers: {} } as unknown as Request & { user?: unknown; session?: unknown };
  const res = mockResponse();
  const next = mock.fn();

  authenticate(req, res, next);
  await flush();

  assert.equal(res.statusCode, 200);
  assert.equal(next.mock.callCount(), 1);
  assert.equal(req.user, user);
  assert.equal(req.session, session);
});

test('requireRole rejects a non-customer role with 403', async () => {
  await mock.module('../db/repositories/profileRepository.js', () => ({
    ProfileRepository: mock.fn(() => ({
      findByBetterAuthId: mock.fn(async () => ({
        _id: 'profile_1',
        role: 'store_manager',
        isActive: true,
      })),
    })),
  }));
  const { requireRole } = await import('../middleware/rbac.js');

  const req = { user: { id: 'user_123' } } as unknown as Request;
  const res = mockResponse();
  const next = mock.fn();

  await requireRole('customer')(req, res, next);
  await flush();

  assert.equal(res.statusCode, 403);
  assert.equal(next.mock.callCount(), 0);
});

test('requireRole allows an allowed role and attaches the profile', async () => {
  const profile = { _id: 'profile_1', betterAuthId: 'user_123', role: 'customer', isActive: true };
  await mock.module('../db/repositories/profileRepository.js', () => ({
    ProfileRepository: mock.fn(() => ({
      findByBetterAuthId: mock.fn(async () => profile),
    })),
  }));
  const { requireRole } = await import('../middleware/rbac.js');

  const req = { user: { id: 'user_123' } } as unknown as Request & { profile?: unknown };
  const res = mockResponse();
  const next = mock.fn();

  await requireRole('customer')(req, res, next);
  await flush();

  assert.equal(res.statusCode, 200);
  assert.equal(next.mock.callCount(), 1);
  assert.equal(req.profile, profile);
});
