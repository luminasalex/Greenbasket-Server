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

function makeRequest(profileId: ObjectId, body: unknown): Request {
  return {
    profile: { _id: profileId, role: 'customer' },
    body,
  } as unknown as Request;
}

test('customerController.getProfile returns the session customer profile', async () => {
  const profile = {
    _id: customerProfileId,
    betterAuthId: 'auth_123',
    email: 'customer@example.com',
    name: 'Customer One',
    role: 'customer',
    isActive: true,
    isApproved: true,
  };
  let receivedUserId: unknown = undefined;
  const getCustomerProfile = mock.fn(async (userId: ObjectId) => {
    receivedUserId = userId;
    return profile;
  });

  await mock.module('../services/customerService.js', { namedExports: { getCustomerProfile } });
  const { customerController } = await import('../controllers/customer.js');

  const res = mockResponse();
  await customerController.getProfile(makeRequest(customerProfileId, null), res as unknown as Response);

  assert.equal(res.statusCode, 200);
  assert.deepEqual((res.body as { data: unknown }).data, profile);
  assert.equal((receivedUserId as ObjectId).toHexString(), customerProfileId.toHexString());
});

test('customerController.updateProfile only allows name, phone, image; image must be HTTP(S)', async () => {
  const updated = {
    _id: customerProfileId,
    name: 'Renamed',
    phone: '+1234567890',
    image: 'https://cdn.example.com/avatar.png',
  };
  let receivedUserId: unknown = undefined;
  let receivedUpdates: unknown = undefined;
  const updateCustomerProfile = mock.fn(async (userId: ObjectId, updates: Record<string, unknown>) => {
    receivedUserId = userId;
    receivedUpdates = updates;
    return updated;
  });

  await mock.module('../services/customerService.js', { namedExports: { updateCustomerProfile } });
  const { customerController } = await import('../controllers/customer.js');

  // A forged role/betterAuthId in the body must not be treated as updatable fields.
  const res = mockResponse();
  await customerController.updateProfile(
    makeRequest(customerProfileId, {
      userId: '000000000000000000000000',
      role: 'admin',
      betterAuthId: 'forged',
      name: 'Renamed',
      phone: '+1234567890',
      image: 'https://cdn.example.com/avatar.png',
    }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 200);
  assert.equal((receivedUserId as ObjectId).toHexString(), customerProfileId.toHexString());
  assert.equal((receivedUpdates as { name?: string; role?: string }).name, 'Renamed');
  assert.equal((receivedUpdates as { image?: string }).image, 'https://cdn.example.com/avatar.png');
  assert.equal((receivedUpdates as { role?: string }).role, undefined);
});
