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

function makeRequest(profileId: ObjectId, body: unknown, params: Record<string, string> = {}): Request {
  return {
    profile: { _id: profileId, role: 'customer' },
    body,
    params,
  } as unknown as Request;
}

test('addressesController.list returns the session customer addresses', async () => {
  const addresses = [{ _id: addressId, userId: customerProfileId, label: 'home', isDefault: true }];
  let receivedUserId: unknown = undefined;
  const getUserAddresses = mock.fn(async (userId: ObjectId) => {
    receivedUserId = userId;
    return addresses;
  });

  await mock.module('../services/addressService.js', { namedExports: { getUserAddresses } });
  const { addressesController } = await import('../controllers/addresses.js');

  const res = mockResponse();
  await addressesController.list(makeRequest(customerProfileId, null), res as unknown as Response);

  assert.equal(res.statusCode, 200);
  assert.deepEqual((res.body as { data: unknown }).data, addresses);
  assert.equal((receivedUserId as ObjectId).toHexString(), customerProfileId.toHexString());
});

test('addressesController.create binds the address to the session customer', async () => {
  const created = { _id: addressId, userId: customerProfileId, label: 'work' };
  let receivedUserId: unknown = undefined;
  let receivedData: unknown = undefined;
  const createAddress = mock.fn(async (userId: ObjectId, data: Record<string, unknown>) => {
    receivedUserId = userId;
    receivedData = data;
    return created;
  });

  await mock.module('../services/addressService.js', { namedExports: { createAddress } });
  const { addressesController } = await import('../controllers/addresses.js');

  const res = mockResponse();
  await addressesController.create(
    makeRequest(customerProfileId, { userId: '000000000000000000000000', label: 'work', isDefault: false }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 201);
  assert.equal((receivedUserId as ObjectId).toHexString(), customerProfileId.toHexString());
  assert.equal((receivedData as { label: string }).label, 'work');
});

test('addressesController.update only accepts an owned addressId', async () => {
  const updated = { _id: addressId, userId: customerProfileId, label: 'home' };
  let receivedUserId: unknown = undefined;
  let receivedAddressId: unknown = undefined;
  const updateAddress = mock.fn(async (userId: ObjectId, addressIdArg: ObjectId) => {
    receivedUserId = userId;
    receivedAddressId = addressIdArg;
    return updated;
  });

  await mock.module('../services/addressService.js', { namedExports: { updateAddress } });
  const { addressesController } = await import('../controllers/addresses.js');

  const res = mockResponse();
  await addressesController.update(
    makeRequest(customerProfileId, { label: 'home' }, { id: addressId.toHexString() }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 200);
  assert.equal((receivedUserId as ObjectId).toHexString(), customerProfileId.toHexString());
  assert.equal((receivedAddressId as ObjectId).toHexString(), addressId.toHexString());
});

test('addressesController.remove deletes an owned address', async () => {
  let receivedUserId: unknown = undefined;
  let receivedAddressId: unknown = undefined;
  const deleteAddress = mock.fn(async (userId: ObjectId, addressIdArg: ObjectId) => {
    receivedUserId = userId;
    receivedAddressId = addressIdArg;
  });

  await mock.module('../services/addressService.js', { namedExports: { deleteAddress } });
  const { addressesController } = await import('../controllers/addresses.js');

  const res = mockResponse();
  await addressesController.remove(
    makeRequest(customerProfileId, null, { id: addressId.toHexString() }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 200);
  assert.deepEqual((res.body as { data: { success: boolean } }).data, { success: true });
  assert.equal((receivedUserId as ObjectId).toHexString(), customerProfileId.toHexString());
  assert.equal((receivedAddressId as ObjectId).toHexString(), addressId.toHexString());
});

test('addressesController.setDefault sets an owned address as default', async () => {
  const address = { _id: addressId, userId: customerProfileId, isDefault: true };
  let receivedUserId: unknown = undefined;
  let receivedAddressId: unknown = undefined;
  const setDefaultAddress = mock.fn(async (userId: ObjectId, addressIdArg: ObjectId) => {
    receivedUserId = userId;
    receivedAddressId = addressIdArg;
    return address;
  });

  await mock.module('../services/addressService.js', { namedExports: { setDefaultAddress } });
  const { addressesController } = await import('../controllers/addresses.js');

  const res = mockResponse();
  await addressesController.setDefault(
    makeRequest(customerProfileId, null, { id: addressId.toHexString() }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 200);
  assert.equal((receivedUserId as ObjectId).toHexString(), customerProfileId.toHexString());
  assert.equal((receivedAddressId as ObjectId).toHexString(), addressId.toHexString());
});
