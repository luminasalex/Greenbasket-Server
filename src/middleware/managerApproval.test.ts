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

function makeStore(ownerId: ObjectId, overrides: Partial<Store> = {}): Store {
  return {
    _id: new ObjectId(),
    name: 'Fresh Market',
    slug: 'fresh-market',
    ownerId,
    isActive: true,
    acceptsCod: true,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

async function runMiddleware(
  profile: Profile,
  options: {
    activeStore?: Store | null;
    existingStore?: Store | null;
    defaultStore?: Store | null;
  } = {}
) {
  let assignedStoreId: ObjectId | undefined;
  let provisionedName: string | undefined;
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
        const store = options.activeStore;
        return store?.ownerId.equals(ownerId) ? store : null;
      },
      async findByOwnerId(ownerId) {
        const store = options.existingStore;
        return store?.ownerId.equals(ownerId) ? store : null;
      },
      async findOrCreateDefaultForOwner(ownerId, ownerName) {
        provisionedName = ownerName;
        return options.defaultStore ?? makeStore(ownerId, { name: ownerName });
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

  return { assignedStoreId, profile, provisionedName };
}

test('approved manager is linked to their existing active owned store', async () => {
  const profile = makeProfile();
  const store = makeStore(profile._id!);

  const result = await runMiddleware(profile, { activeStore: store });

  assert.ok(result.assignedStoreId?.equals(store._id!));
  assert.ok(result.profile.storeId?.equals(store._id!));
});

test('manager is not linked to a store owned by someone else', async () => {
  const profile = makeProfile();
  const foreignStore = makeStore(new ObjectId());
  const defaultStore = makeStore(profile._id!);

  const result = await runMiddleware(profile, {
    activeStore: foreignStore,
    defaultStore,
  });

  assert.ok(result.assignedStoreId?.equals(defaultStore._id!));
  assert.ok(result.profile.storeId?.equals(defaultStore._id!));
  assert.equal(result.profile.storeId?.equals(foreignStore._id!), false);
});

test('manager without a store receives a default store based on their profile name', async () => {
  const profile = makeProfile({ name: 'Fresh Market Manager' });
  const defaultStore = makeStore(profile._id!, { name: 'Fresh Market Manager' });

  const result = await runMiddleware(profile, { defaultStore });

  assert.equal(result.provisionedName, profile.name);
  assert.ok(result.assignedStoreId?.equals(defaultStore._id!));
  assert.ok(result.profile.storeId?.equals(defaultStore._id!));
});

test('manager is not given a new store when an existing owned store is inactive', async () => {
  const profile = makeProfile();
  const inactiveStore = makeStore(profile._id!, { isActive: false });

  const result = await runMiddleware(profile, { existingStore: inactiveStore });

  assert.equal(result.assignedStoreId, undefined);
  assert.equal(result.profile.storeId, undefined);
  assert.equal(result.provisionedName, undefined);
});

test('existing manager store assignment is not overwritten', async () => {
  const assignedStoreId = new ObjectId();
  const profile = makeProfile({ storeId: assignedStoreId });
  const store = makeStore(profile._id!);

  const result = await runMiddleware(profile, { activeStore: store });

  assert.equal(result.assignedStoreId, undefined);
  assert.ok(result.profile.storeId?.equals(assignedStoreId));
});
