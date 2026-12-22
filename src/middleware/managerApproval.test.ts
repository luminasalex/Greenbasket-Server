import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ObjectId } from 'mongodb';
import type { NextFunction, Request, Response } from 'express';
import { Profile, Store } from '../types/database.js';
import { createManagerApproval } from './managerApproval.js';

function makeProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    _id: new ObjectId(),
    betterAuthId: 'better-auth-manager',
    email: 'manager@example.test',
    name: 'Store Manager',
    role: 'store_manager',
    isActive: true,
    isApproved: true,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makeStore(ownerId: ObjectId): Store {
  return {
    _id: new ObjectId(),
    name: 'Fresh Market',
    slug: 'fresh-market',
    ownerId,
    isActive: true,
    acceptsCod: true,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
  };
}

async function runMiddleware(profile: Profile, store: Store | null) {
  let assignedStoreId: ObjectId | undefined;
  const middleware = createManagerApproval({
    profileRepository: {
      async findByBetterAuthId() {
        return profile;
      },
      async assignStoreIfMissing(_profileId, storeId) {
        assignedStoreId = storeId;
        profile.storeId = storeId;
        return profile;
      },
    },
    storeRepository: {
      async findActiveByOwnerId(ownerId) {
        return store?.ownerId.equals(ownerId) ? store : null;
      },
    },
  });
  const req = {
    user: { id: profile.betterAuthId },
  } as unknown as Request;
  const res = {
    status() {
      return this;
    },
    json() {
      return this;
    },
  } as unknown as Response;

  await new Promise<void>((resolve, reject) => {
    const next: NextFunction = (error?: unknown) => {
      if (error) {
        reject(error);
      } else {
        resolve();
      }
    };
    middleware(req, res, next);
  });

  return { assignedStoreId, profile };
}

test('approved manager is linked to their existing active owned store', async () => {
  const profile = makeProfile();
  const store = makeStore(profile._id!);

  const result = await runMiddleware(profile, store);

  assert.ok(result.assignedStoreId?.equals(store._id!));
  assert.ok(result.profile.storeId?.equals(store._id!));
});

test('manager is not linked to a store owned by someone else', async () => {
  const profile = makeProfile();
  const store = makeStore(new ObjectId());

  const result = await runMiddleware(profile, store);

  assert.equal(result.assignedStoreId, undefined);
  assert.equal(result.profile.storeId, undefined);
});

test('existing manager store assignment is not overwritten', async () => {
  const assignedStoreId = new ObjectId();
  const profile = makeProfile({ storeId: assignedStoreId });
  const store = makeStore(profile._id!);

  const result = await runMiddleware(profile, store);

  assert.equal(result.assignedStoreId, undefined);
  assert.ok(result.profile.storeId?.equals(assignedStoreId));
});
