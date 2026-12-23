import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { createProfileController } from './profile.js';
import { createProfileService } from '../services/profileService.js';
import { ServiceError } from '../services/serviceError.js';
import type { Profile } from '../types/database.js';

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

function makeProfile(role: Profile['role'], id = new ObjectId(), isActive = true): Profile {
  const now = new Date('2026-12-23T00:00:00Z');
  return {
    _id: id,
    betterAuthId: `auth-${id.toHexString()}`,
    email: `${role}@example.test`,
    name: role,
    role,
    isActive,
    isApproved: true,
    createdAt: now,
    updatedAt: now,
  };
}

function makeRequest(profile: Profile, params: Record<string, string> = {}, query: Request['query'] = {}, body: unknown = {}): Request {
  return {
    profile,
    params,
    query,
    body,
  } as unknown as Request;
}

test('admin, manager, and customer can access their own private profile', async () => {
  for (const role of ['admin', 'store_manager', 'customer'] as const) {
    const own = makeProfile(role);
    const service = createProfileService({
      store: {
        findById: async (id) => (id.equals(own._id!) ? own : null),
        updateById: async (id, updates) =>
          id.equals(own._id!) ? { ...own, ...updates } : null,
      },
    });
    const controller = createProfileController({
      getProfile: service.getProfile,
      updateProfile: service.updateProfile,
    });
    const res = mockResponse();

    await controller.get(makeRequest(own), res as unknown as Response);

    assert.equal(res.statusCode, 200);
    assert.deepEqual((res.body as { data: Profile }).data._id, own._id);

    const updateRes = mockResponse();
    await controller.update(
      makeRequest(own, {}, {}, { name: `${role}-updated` }),
      updateRes as unknown as Response
    );
    assert.equal(updateRes.statusCode, 200);
    assert.equal((updateRes.body as { data: Profile }).data.name, `${role}-updated`);
  }
});

test('admin, manager, and customer cannot access another private profile', async () => {
  for (const role of ['admin', 'store_manager', 'customer'] as const) {
    const current = makeProfile(role);
    const other = makeProfile(role);
    const controller = createProfileController({
      getProfile: async () => current,
      updateProfile: async () => current,
    });
    const res = mockResponse();

    await assert.rejects(
      controller.get(
        makeRequest(current, { id: other._id!.toHexString() }),
        res as unknown as Response
      ),
      (error: unknown) => error instanceof ServiceError && error.statusCode === 403
    );
  }
});

test('unauthorized profile updates with a client-supplied identity are denied', async () => {
  const current = makeProfile('customer');
  const controller = createProfileController({
    getProfile: async () => current,
    updateProfile: async () => current,
  });

  await assert.rejects(
    controller.update(
      makeRequest(current, {}, {}, { userId: new ObjectId().toHexString(), name: 'Changed' }),
      mockResponse() as unknown as Response
    ),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 403
  );

  await assert.rejects(
    controller.update(
      makeRequest(current, { id: new ObjectId().toHexString() }, {}, { name: 'Changed' }),
      mockResponse() as unknown as Response
    ),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 403
  );
});

test('unauthenticated private-profile access is denied', async () => {
  const controller = createProfileController({
    getProfile: async () => {
      throw new Error('should not run');
    },
  });

  await assert.rejects(
    controller.get({ params: {}, query: {}, profile: undefined } as unknown as Request, mockResponse() as unknown as Response),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 401
  );
});
