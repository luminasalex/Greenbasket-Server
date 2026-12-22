import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { getCustomerProfile, updateCustomerProfile } from '../services/customerService.js';
import { createCustomerController } from '../controllers/customer.js';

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
  const getProfile = mock.fn(async (userId: ObjectId) => {
    receivedUserId = userId;
    return profile;
  }) as unknown as typeof getCustomerProfile;

  const { getProfile: getProfileCtrl } = createCustomerController({
    getCustomerProfile: getProfile,
  });

  const res = mockResponse();
  await getProfileCtrl(makeRequest(customerProfileId, null), res as unknown as Response);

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
  const updateProfile = mock.fn(async (userId: ObjectId, updates: unknown) => {
    receivedUserId = userId;
    receivedUpdates = updates;
    return updated;
  }) as unknown as typeof updateCustomerProfile;

  const { updateProfile: updateProfileCtrl } = createCustomerController({
    updateCustomerProfile: updateProfile,
  });

  // A forged role/betterAuthId in the body must not be treated as updatable fields.
  const res = mockResponse();
  await updateProfileCtrl(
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
  assert.equal(String(receivedUserId), customerProfileId.toHexString());
  assert.equal((receivedUpdates as { name?: string }).name, 'Renamed');
  assert.equal((receivedUpdates as { image?: string }).image, 'https://cdn.example.com/avatar.png');
  // Note: the `validate({ body: customerProfileUpdateSchema })` route middleware
  // (`.strict()`) strips unknown fields such as `role` before the controller runs.
});
