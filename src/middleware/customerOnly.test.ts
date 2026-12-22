import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { getAuth } from '../auth/better-auth.js';
import { createAuthenticate } from '../middleware/auth.js';
import { createRequireRole } from '../middleware/rbac.js';
import { requireCustomer } from '../middleware/customerOnly.js';
import type { ProfileRepository } from '../db/repositories/profileRepository.js';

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

function flush() {
  return Promise.resolve();
}

test('customerOnly.requireCustomer composes authenticate and requireRole("customer")', async () => {
  assert.equal(requireCustomer.length, 2);
  assert.equal(typeof requireCustomer[0], 'function');
  assert.equal(typeof requireCustomer[1], 'function');
});

test('authenticate returns 401 without a valid Better Auth session', async () => {
  const authenticate = createAuthenticate({
    getAuth: (() => ({ api: { getSession: async () => null } })) as unknown as typeof getAuth,
  });

  const req = { headers: {} } as unknown as Request;
  const res = mockResponse();
  const next = mock.fn();

  authenticate(req, res as unknown as Response, next);
  await flush();

  assert.equal(res.statusCode, 401);
  assert.equal((res.body as { success: boolean }).success, false);
  assert.equal(next.mock.callCount(), 0);
});

test('authenticate attaches user and session on success', async () => {
  const user = { id: 'user_123', email: 'customer@example.com' };
  const session = { id: 'sess_1', userId: 'user_123' };
  const authenticate = createAuthenticate({
    getAuth: (() => ({
      api: { getSession: async () => ({ session, user }) },
    })) as unknown as typeof getAuth,
  });

  const req = { headers: {} } as unknown as Request & { user?: unknown; session?: unknown };
  const res = mockResponse();
  const next = mock.fn();

  authenticate(req, res as unknown as Response, next);
  await flush();

  assert.equal(next.mock.callCount(), 1);
  assert.equal(req.user, user);
  assert.equal(req.session, session);
});

test('requireRole rejects a non-customer role with 403', async () => {
  const profileRepository = {
    findByBetterAuthId: mock.fn(async () => ({
      _id: 'profile_1',
      role: 'store_manager',
      isActive: true,
    })),
  } as unknown as ProfileRepository;
  const requireCustomerRole = createRequireRole(['customer'], {
    profileRepository,
  });

  const req = { user: { id: 'user_123' } } as unknown as Request;
  const res = mockResponse();
  const next = mock.fn();

  await requireCustomerRole(req, res as unknown as Response, next);
  await flush();

  assert.equal(res.statusCode, 403);
  assert.equal(next.mock.callCount(), 0);
});

test('requireRole allows an allowed role and attaches the profile', async () => {
  const profile = { _id: 'profile_1', betterAuthId: 'user_123', role: 'customer', isActive: true };
  const profileRepository = {
    findByBetterAuthId: mock.fn(async () => profile),
  } as unknown as ProfileRepository;
  const requireCustomerRole = createRequireRole(['customer'], {
    profileRepository,
  });

  const req = { user: { id: 'user_123' } } as unknown as Request & { profile?: unknown };
  const res = mockResponse();
  const next = mock.fn();

  await requireCustomerRole(req, res as unknown as Response, next);
  await flush();

  assert.equal(next.mock.callCount(), 1);
  assert.equal(req.profile, profile);
});
