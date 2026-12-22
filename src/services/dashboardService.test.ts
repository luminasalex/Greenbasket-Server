import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Document, ObjectId } from 'mongodb';
import { Profile, Store } from '../types/database.js';
import { createDashboardService, DashboardDataStore } from './dashboardService.js';
import { ServiceError } from './serviceError.js';

function createProfile(overrides: Partial<Profile> = {}): Profile {
  return {
    _id: new ObjectId(),
    betterAuthId: `ba-${new ObjectId().toHexString()}`,
    email: 'user@example.com',
    name: 'Test User',
    role: 'customer',
    isActive: true,
    isApproved: true,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

function createStoreDoc(overrides: Partial<Store> = {}): Store {
  return {
    _id: new ObjectId(),
    name: 'Fresh Market',
    slug: 'fresh-market',
    ownerId: new ObjectId(),
    isActive: true,
    acceptsCod: true,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

function createFakeDataStore(config: {
  profiles?: Profile[];
  stores?: Store[];
  profileAgg?: Document[];
  storeAgg?: Document[];
  productAgg?: Document[];
  orderAgg?: Document[];
  dailyAgg?: Document[];
  paymentAgg?: Document[];
  failOn?: keyof DashboardDataStore;
}) {
  const capturedPipelines = {
    profiles: [] as Document[][],
    stores: [] as Document[][],
    products: [] as Document[][],
    orders: [] as Document[][],
    payments: [] as Document[][],
  };

  const store: DashboardDataStore = {
    async findProfileById(profileId) {
      return (config.profiles ?? []).find((p) => p._id?.equals(profileId)) ?? null;
    },
    async findProfileByBetterAuthId(betterAuthId) {
      return (config.profiles ?? []).find((p) => p.betterAuthId === betterAuthId) ?? null;
    },
    async findActiveOwnedStore(storeId, ownerId) {
      return (
        (config.stores ?? []).find(
          (s) => s._id?.equals(storeId) && s.ownerId.equals(ownerId) && s.isActive
        ) ?? null
      );
    },
    async aggregateProfiles(pipeline) {
      if (config.failOn === 'aggregateProfiles') throw new Error('db failure');
      capturedPipelines.profiles.push(pipeline);
      return config.profileAgg ?? [];
    },
    async aggregateStores(pipeline) {
      if (config.failOn === 'aggregateStores') throw new Error('db failure');
      capturedPipelines.stores.push(pipeline);
      return config.storeAgg ?? [];
    },
    async aggregateProducts(pipeline) {
      if (config.failOn === 'aggregateProducts') throw new Error('db failure');
      capturedPipelines.products.push(pipeline);
      return config.productAgg ?? [];
    },
    async aggregateOrders(pipeline) {
      if (config.failOn === 'aggregateOrders') throw new Error('db failure');
      capturedPipelines.orders.push(pipeline);
      const isDaily = pipeline.some((stage) => '$sort' in stage);
      return isDaily ? (config.dailyAgg ?? []) : (config.orderAgg ?? []);
    },
    async aggregatePayments(pipeline) {
      if (config.failOn === 'aggregatePayments') throw new Error('db failure');
      capturedPipelines.payments.push(pipeline);
      return config.paymentAgg ?? [];
    },
  };

  return { store, capturedPipelines };
}

test('getDashboardIdentity returns only authoritative role and account status fields', async () => {
  const cases = [
    { role: 'customer' as const, isApproved: true },
    { role: 'admin' as const, isApproved: true },
    { role: 'store_manager' as const, isApproved: true },
    { role: 'store_manager' as const, isApproved: false },
  ];

  for (const profileData of cases) {
    const profile = createProfile(profileData);
    const service = createDashboardService({
      store: createFakeDataStore({ profiles: [profile] }).store,
    });

    assert.deepEqual(await service.getDashboardIdentity(profile.betterAuthId), {
      id: profile._id!.toHexString(),
      role: profile.role,
      isApproved: profile.isApproved,
      isActive: profile.isActive,
    });
  }
});

test('getDashboardIdentity rejects an authenticated user without an application profile', async () => {
  const service = createDashboardService({ store: createFakeDataStore({}).store });

  await assert.rejects(
    service.getDashboardIdentity('missing-profile'),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 403
  );
});

test('getPlatformStats aggregates admin metrics without store scoping', async () => {
  const admin = createProfile({ role: 'admin' });
  const fake = createFakeDataStore({
    profiles: [admin],
    storeAgg: [{ _id: null, total: 5, active: 4, inactive: 1 }],
    productAgg: [{ _id: null, total: 42, active: 38, inactive: 4, outOfStock: 3 }],
    orderAgg: [
      {
        totals: [{ _id: null, total: 10, grossRevenue: 245.556, paidRevenue: 190.2 }],
        byStatus: [
          { _id: 'delivered', count: 6 },
          { _id: 'pending', count: 3 },
          { _id: 'cancelled', count: 1 },
        ],
      },
    ],
    profileAgg: [
      {
        totals: [{ _id: null, total: 20, active: 18, inactive: 2, pendingManagerApprovals: 2 }],
        byRole: [
          { _id: 'customer', count: 15 },
          { _id: 'store_manager', count: 4 },
          { _id: 'admin', count: 1 },
        ],
      },
    ],
    paymentAgg: [
      {
        totals: [{ _id: null, totalTransactions: 12, totalAmount: 300.129 }],
        byStatus: [
          { _id: 'paid', count: 7, amount: 190.2 },
          { _id: 'pending', count: 3, amount: 80.5 },
          { _id: 'failed', count: 2, amount: 29.429 },
        ],
        byProvider: [
          { _id: 'cod', count: 5, amount: 120 },
          { _id: 'sslcommerz', count: 7, amount: 180.129 },
        ],
      },
    ],
  });

  const service = createDashboardService({ store: fake.store });
  const stats = await service.getPlatformStats(admin._id!);

  assert.deepEqual(stats.stores, { total: 5, active: 4, inactive: 1 });
  assert.deepEqual(stats.products, { total: 42, active: 38, inactive: 4, outOfStock: 3 });
  assert.equal(stats.orders.total, 10);
  assert.equal(stats.orders.grossRevenue, 245.56);
  assert.equal(stats.orders.paidRevenue, 190.2);
  assert.equal(stats.orders.byStatus.delivered, 6);
  assert.equal(stats.orders.byStatus.cancelled, 1);
  assert.equal(stats.orders.byStatus.processing, 0);
  assert.equal(stats.users.total, 20);
  assert.equal(stats.users.byRole.customer, 15);
  assert.equal(stats.users.pendingManagerApprovals, 2);
  assert.equal(stats.payments.totalTransactions, 12);
  assert.equal(stats.payments.totalAmount, 300.13);
  assert.equal(stats.payments.byProvider.sslcommerz.count, 7);
  assert.equal(stats.payments.byStatus.failed.amount, 29.43);
  assert.equal(fake.capturedPipelines.orders[0]?.[0]?.$match, undefined);
  assert.equal(fake.capturedPipelines.payments[0]?.[0]?.$match, undefined);
});

test('getStoreDashboardStats strictly scopes all aggregations to the owned store', async () => {
  const managerId = new ObjectId();
  const ownedStoreId = new ObjectId();
  const manager = createProfile({
    _id: managerId,
    role: 'store_manager',
    isApproved: true,
    storeId: ownedStoreId,
  });
  const ownedStore = createStoreDoc({
    _id: ownedStoreId,
    name: 'Green Valley',
    ownerId: managerId,
  });

  const fake = createFakeDataStore({
    profiles: [manager],
    stores: [ownedStore],
    productAgg: [{ _id: null, total: 10, active: 9, inactive: 1, outOfStock: 2, lowStock: 3 }],
    orderAgg: [
      {
        totals: [{ _id: null, total: 4, grossRevenue: 88.5, paidRevenue: 50 }],
        byStatus: [{ _id: 'confirmed', count: 4 }],
      },
    ],
    paymentAgg: [
      {
        totals: [{ _id: null, totalTransactions: 4, totalAmount: 88.5 }],
        byStatus: [{ _id: 'paid', count: 2, amount: 50 }],
        byProvider: [{ _id: 'cod', count: 4, amount: 88.5 }],
      },
    ],
    dailyAgg: [{ _id: '2026-12-20', orders: 2, revenue: 44.25 }],
  });

  const service = createDashboardService({
    store: fake.store,
    now: () => new Date('2026-12-22T00:00:00.000Z'),
  });
  const stats = await service.getStoreDashboardStats(managerId);

  assert.ok(stats.storeId.equals(ownedStoreId));
  assert.equal(stats.storeName, 'Green Valley');
  assert.equal(stats.products.lowStock, 3);
  assert.deepEqual(stats.dailySales, [{ date: '2026-12-20', orders: 2, revenue: 44.25 }]);

  // Verify every aggregation pipeline starts with $match: { storeId: ownedStoreId }
  for (const pipeline of [
    fake.capturedPipelines.products[0],
    fake.capturedPipelines.orders[0],
    fake.capturedPipelines.orders[1],
    fake.capturedPipelines.payments[0],
  ]) {
    const match = pipeline?.[0]?.$match as { storeId?: ObjectId } | undefined;
    assert.ok(match?.storeId?.equals(ownedStoreId));
  }
});

test('empty aggregation results return zeroed dashboard structures safely', async () => {
  const admin = createProfile({ role: 'admin' });
  const fake = createFakeDataStore({ profiles: [admin] });
  const service = createDashboardService({ store: fake.store });

  const stats = await service.getPlatformStats(admin._id!);

  assert.deepEqual(stats.stores, { total: 0, active: 0, inactive: 0 });
  assert.deepEqual(stats.products, { total: 0, active: 0, inactive: 0, outOfStock: 0 });
  assert.equal(stats.orders.total, 0);
  assert.equal(stats.orders.grossRevenue, 0);
  assert.equal(stats.users.total, 0);
  assert.equal(stats.payments.totalTransactions, 0);
  assert.equal(stats.payments.totalAmount, 0);
});

test('role and store ownership checks block unauthorized access', async () => {
  const customer = createProfile({ role: 'customer' });
  const unapprovedManager = createProfile({
    role: 'store_manager',
    isApproved: false,
    storeId: new ObjectId(),
  });
  const otherOwnerManager = createProfile({
    role: 'store_manager',
    isApproved: true,
    storeId: new ObjectId(),
  });
  const someoneElsesStore = createStoreDoc({
    _id: otherOwnerManager.storeId,
    ownerId: new ObjectId(),
  });
  const noStoreManager = createProfile({
    role: 'store_manager',
    isApproved: true,
  });
  const inactiveManager = createProfile({
    role: 'store_manager',
    isActive: false,
    isApproved: true,
    storeId: new ObjectId(),
  });
  const managerWithInactiveStore = createProfile({
    role: 'store_manager',
    isApproved: true,
    storeId: new ObjectId(),
  });
  const inactiveStore = createStoreDoc({
    _id: managerWithInactiveStore.storeId,
    ownerId: managerWithInactiveStore._id!,
    isActive: false,
  });

  const fake = createFakeDataStore({
    profiles: [
      customer,
      unapprovedManager,
      otherOwnerManager,
      noStoreManager,
      inactiveManager,
      managerWithInactiveStore,
    ],
    stores: [someoneElsesStore, inactiveStore],
  });
  const service = createDashboardService({ store: fake.store });

  await assert.rejects(
    service.getPlatformStats(customer._id!),
    (err: unknown) => err instanceof ServiceError && err.statusCode === 403
  );
  await assert.rejects(
    service.getStoreDashboardStats(unapprovedManager._id!),
    (err: unknown) => err instanceof ServiceError && err.statusCode === 403
  );
  await assert.rejects(
    service.getStoreDashboardStats(otherOwnerManager._id!),
    (err: unknown) => err instanceof ServiceError && err.statusCode === 403
  );
  await assert.rejects(
    service.getStoreDashboardStats(noStoreManager._id!),
    (err: unknown) => err instanceof ServiceError && err.statusCode === 404
  );
  await assert.rejects(
    service.getStoreDashboardStats(inactiveManager._id!),
    (err: unknown) => err instanceof ServiceError && err.statusCode === 403
  );
  await assert.rejects(
    service.getStoreDashboardStats(managerWithInactiveStore._id!),
    (err: unknown) => err instanceof ServiceError && err.statusCode === 403
  );
});

test('getPaymentTransactionSummary scopes store_manager payments and leaves admin unscoped', async () => {
  const admin = createProfile({ role: 'admin' });
  const managerId = new ObjectId();
  const storeId = new ObjectId();
  const manager = createProfile({
    _id: managerId,
    role: 'store_manager',
    isApproved: true,
    storeId,
  });
  const ownedStore = createStoreDoc({ _id: storeId, ownerId: managerId });

  const fake = createFakeDataStore({
    profiles: [admin, manager],
    stores: [ownedStore],
  });
  const service = createDashboardService({ store: fake.store });

  await service.getPaymentTransactionSummary(admin._id!, { role: 'admin' });
  await service.getPaymentTransactionSummary(managerId, { role: 'store_manager' });

  assert.equal(fake.capturedPipelines.payments[0]?.[0]?.$match, undefined);
  const managerMatch = fake.capturedPipelines.payments[1]?.[0]?.$match as
    { storeId?: ObjectId } | undefined;
  assert.ok(managerMatch?.storeId?.equals(storeId));
});

test('aggregation failures are wrapped in a safe 500 ServiceError', async () => {
  const admin = createProfile({ role: 'admin' });
  const fake = createFakeDataStore({
    profiles: [admin],
    failOn: 'aggregateOrders',
  });
  const service = createDashboardService({ store: fake.store });

  await assert.rejects(
    service.getPlatformStats(admin._id!),
    (err: unknown) =>
      err instanceof ServiceError &&
      err.statusCode === 500 &&
      err.message === 'Failed to aggregate platform statistics'
  );
});
