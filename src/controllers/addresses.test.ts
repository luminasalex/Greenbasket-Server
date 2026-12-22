import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import {
  createAddress,
  deleteAddress,
  getDefaultAddress,
  getUserAddresses,
  setDefaultAddress,
  updateAddress,
} from '../services/addressService.js';
import { createAddressesController } from '../controllers/addresses.js';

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

function makeRequest(
  profileId: ObjectId,
  body: unknown,
  params: Record<string, string> = {}
): Request {
  return {
    profile: { _id: profileId, role: 'customer' },
    body,
    params,
  } as unknown as Request;
}

test('addressesController.list returns the session customer addresses', async () => {
  const addresses = [{ _id: addressId, userId: customerProfileId, label: 'home', isDefault: true }];
  let receivedUserId: unknown = undefined;
  const list = mock.fn(async (userId: ObjectId) => {
    receivedUserId = userId;
    return addresses;
  }) as unknown as typeof getUserAddresses;

  const { list: listCtrl } = createAddressesController({ getUserAddresses: list });

  const res = mockResponse();
  await listCtrl(makeRequest(customerProfileId, null), res as unknown as Response);

  assert.equal(res.statusCode, 200);
  assert.deepEqual((res.body as { data: unknown }).data, addresses);
  assert.equal(String(receivedUserId), customerProfileId.toHexString());
});

test('addressesController.create binds the address to the session customer', async () => {
  const created = { _id: addressId, userId: customerProfileId, label: 'work' };
  let receivedUserId: unknown = undefined;
  let receivedData: unknown = undefined;
  const create = mock.fn(async (userId: ObjectId, data: unknown) => {
    receivedUserId = userId;
    receivedData = data;
    return created;
  }) as unknown as typeof createAddress;

  const { create: createCtrl } = createAddressesController({ createAddress: create });

  const res = mockResponse();
  await createCtrl(
    makeRequest(customerProfileId, {
      userId: '000000000000000000000000',
      label: 'work',
      isDefault: false,
    }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 201);
  assert.equal(String(receivedUserId), customerProfileId.toHexString());
  assert.equal((receivedData as { label: string }).label, 'work');
});

test('addressesController.update only accepts an owned addressId', async () => {
  const updated = { _id: addressId, userId: customerProfileId, label: 'home' };
  let receivedUserId: unknown = undefined;
  let receivedAddressId: unknown = undefined;
  const update = mock.fn(async (userId: ObjectId, addressIdArg: ObjectId) => {
    receivedUserId = userId;
    receivedAddressId = addressIdArg;
    return updated;
  }) as unknown as typeof updateAddress;

  const { update: updateCtrl } = createAddressesController({ updateAddress: update });

  const res = mockResponse();
  await updateCtrl(
    makeRequest(customerProfileId, { label: 'home' }, { id: addressId.toHexString() }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 200);
  assert.equal(String(receivedUserId), customerProfileId.toHexString());
  assert.equal(String(receivedAddressId), addressId.toHexString());
});

test('addressesController.remove deletes an owned address', async () => {
  let receivedUserId: unknown = undefined;
  let receivedAddressId: unknown = undefined;
  const remove = mock.fn(async (userId: ObjectId, addressIdArg: ObjectId) => {
    receivedUserId = userId;
    receivedAddressId = addressIdArg;
  }) as unknown as typeof deleteAddress;

  const { remove: removeCtrl } = createAddressesController({ deleteAddress: remove });

  const res = mockResponse();
  await removeCtrl(
    makeRequest(customerProfileId, null, { id: addressId.toHexString() }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 200);
  assert.deepEqual((res.body as { data: { success: boolean } }).data, { success: true });
  assert.equal(String(receivedUserId), customerProfileId.toHexString());
  assert.equal(String(receivedAddressId), addressId.toHexString());
});

test('addressesController.setDefault sets an owned address as default', async () => {
  const address = { _id: addressId, userId: customerProfileId, isDefault: true };
  let receivedUserId: unknown = undefined;
  let receivedAddressId: unknown = undefined;
  const setDefault = mock.fn(async (userId: ObjectId, addressIdArg: ObjectId) => {
    receivedUserId = userId;
    receivedAddressId = addressIdArg;
    return address;
  }) as unknown as typeof setDefaultAddress;

  const { setDefault: setDefaultCtrl } = createAddressesController({
    setDefaultAddress: setDefault,
  });

  const res = mockResponse();
  await setDefaultCtrl(
    makeRequest(customerProfileId, null, { id: addressId.toHexString() }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 200);
  assert.equal(String(receivedUserId), customerProfileId.toHexString());
  assert.equal(String(receivedAddressId), addressId.toHexString());
});

test('addressesController.getDefault returns the customer default address', async () => {
  const address = { _id: addressId, userId: customerProfileId, isDefault: true };
  let receivedUserId: unknown = undefined;
  const getDefault = mock.fn(async (userId: ObjectId) => {
    receivedUserId = userId;
    return address;
  }) as unknown as typeof getDefaultAddress;

  const { getDefault: getDefaultCtrl } = createAddressesController({
    getDefaultAddress: getDefault,
  });

  const res = mockResponse();
  await getDefaultCtrl(makeRequest(customerProfileId, null), res as unknown as Response);

  assert.equal(res.statusCode, 200);
  assert.deepEqual((res.body as { data: unknown }).data, address);
  assert.equal(String(receivedUserId), customerProfileId.toHexString());
});
