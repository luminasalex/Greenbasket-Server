import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Filter, ObjectId } from 'mongodb';
import { AdminDataStore, createAdminService } from './adminService.js';
import { Payment, Profile } from '../types/database.js';
import { ServiceError } from './serviceError.js';
import { adminPaymentListQuerySchema, adminUserListQuerySchema } from '../validators/schemas.js';

const fixedNow = new Date('2026-12-22T10:00:00.000Z');

function makeProfile(role: Profile['role'], overrides: Partial<Profile> = {}): Profile {
  return {
    _id: new ObjectId(),
    betterAuthId: `auth-${new ObjectId().toHexString()}`,
    email: `${role}@example.com`,
    name: 'Test User',
    role,
    isActive: true,
    isApproved: role !== 'store_manager',
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makePayment(overrides: Partial<Payment> = {}): Payment {
  return {
    _id: new ObjectId(),
    orderId: new ObjectId(),
    userId: new ObjectId(),
    storeId: new ObjectId(),
    amount: 25.5,
    currency: 'USD',
    status: 'paid',
    provider: 'sslcommerz',
    transactionId: 'txn-123',
    gatewayResponse: { private: 'do not expose' },
    createdAt: new Date('2026-12-20T00:00:00.000Z'),
    updatedAt: new Date('2026-12-20T00:00:00.000Z'),
    ...overrides,
  };
}

function makeStore(
  config: {
    profiles?: Profile[];
    payments?: Payment[];
  } = {}
) {
  const profileRecords = config.profiles ?? [];
  const paymentRecords = config.payments ?? [];
  const captured: {
    userFilter?: Filter<Profile>;
    userSkip?: number;
    userLimit?: number;
    paymentFilter?: Filter<Payment>;
    paymentSkip?: number;
    paymentLimit?: number;
    approval?: { id: ObjectId; adminId: ObjectId; isApproved: boolean; now: Date };
    active?: { id: ObjectId; isActive: boolean; now: Date };
  } = {};

  const store: AdminDataStore = {
    async findProfileById(id) {
      return profileRecords.find((profile) => profile._id?.equals(id)) ?? null;
    },
    async listProfiles(filter, skip, limit) {
      captured.userFilter = filter;
      captured.userSkip = skip;
      captured.userLimit = limit;
      return profileRecords
        .filter((profile) => {
          const role = typeof filter.role === 'string' ? filter.role : undefined;
          const isActive = typeof filter.isActive === 'boolean' ? filter.isActive : undefined;
          const isApproved = typeof filter.isApproved === 'boolean' ? filter.isApproved : undefined;
          return (
            (!role || profile.role === role) &&
            (isActive === undefined || profile.isActive === isActive) &&
            (isApproved === undefined || profile.isApproved === isApproved)
          );
        })
        .slice(skip, skip + limit);
    },
    async countProfiles(filter) {
      const role = typeof filter.role === 'string' ? filter.role : undefined;
      const isActive = typeof filter.isActive === 'boolean' ? filter.isActive : undefined;
      const isApproved = typeof filter.isApproved === 'boolean' ? filter.isApproved : undefined;
      return profileRecords.filter(
        (profile) =>
          (!role || profile.role === role) &&
          (isActive === undefined || profile.isActive === isActive) &&
          (isApproved === undefined || profile.isApproved === isApproved)
      ).length;
    },
    async setManagerApproval(id, adminId, isApproved, now) {
      captured.approval = { id, adminId, isApproved, now };
      const profile = profileRecords.find((item) => item._id?.equals(id));
      if (!profile || profile.role !== 'store_manager') return null;
      profile.isApproved = isApproved;
      profile.updatedAt = now;
      if (isApproved) {
        profile.approvedBy = adminId;
        profile.approvedAt = now;
      }
      return profile;
    },
    async setUserActive(id, isActive, now) {
      captured.active = { id, isActive, now };
      const profile = profileRecords.find((item) => item._id?.equals(id));
      if (!profile) return null;
      profile.isActive = isActive;
      profile.updatedAt = now;
      return profile;
    },
    async listPayments(filter, skip, limit) {
      captured.paymentFilter = filter;
      captured.paymentSkip = skip;
      captured.paymentLimit = limit;
      return paymentRecords
        .filter((payment) => {
          const status = typeof filter.status === 'string' ? filter.status : undefined;
          const provider = typeof filter.provider === 'string' ? filter.provider : undefined;
          return (
            (!status || payment.status === status) && (!provider || payment.provider === provider)
          );
        })
        .slice(skip, skip + limit);
    },
    async countPayments(filter) {
      const status = typeof filter.status === 'string' ? filter.status : undefined;
      const provider = typeof filter.provider === 'string' ? filter.provider : undefined;
      return paymentRecords.filter(
        (payment) =>
          (!status || payment.status === status) && (!provider || payment.provider === provider)
      ).length;
    },
    async findPaymentById(id) {
      return paymentRecords.find((payment) => payment._id?.equals(id)) ?? null;
    },
  };

  return { store, captured, profileRecords, paymentRecords };
}

test('admin list APIs require an active admin profile', async () => {
  const customer = makeProfile('customer');
  const inactiveAdmin = makeProfile('admin', { isActive: false });
  const fake = makeStore({ profiles: [customer, inactiveAdmin] });
  const service = createAdminService({ store: fake.store });

  await assert.rejects(
    service.listUsers(customer._id!, adminUserListQuerySchema.parse({})),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 403
  );
  await assert.rejects(
    service.listPayments(inactiveAdmin._id!, adminPaymentListQuerySchema.parse({})),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 403
  );
});

test('user listing applies role and status filters with bounded pagination', async () => {
  const admin = makeProfile('admin');
  const users = [
    admin,
    makeProfile('store_manager', { isApproved: false }),
    makeProfile('store_manager', { isApproved: false }),
    makeProfile('customer', { isActive: false }),
  ];
  const fake = makeStore({ profiles: users });
  const service = createAdminService({ store: fake.store });
  const query = adminUserListQuerySchema.parse({
    page: '2',
    limit: '1',
    role: 'store_manager',
    isActive: 'true',
    isApproved: 'false',
  });

  const result = await service.listUsers(admin._id!, query);

  assert.deepEqual(fake.captured.userFilter, {
    role: 'store_manager',
    isActive: true,
    isApproved: false,
  });
  assert.equal(fake.captured.userSkip, 1);
  assert.equal(fake.captured.userLimit, 1);
  assert.equal(result.page, 2);
  assert.equal(result.total, 2);
  assert.equal(result.totalPages, 2);
  assert.equal(result.items.length, 1);
  assert.equal('betterAuthId' in result.items[0], false);
});

test('payment listing filters and paginates without exposing raw gateway responses', async () => {
  const admin = makeProfile('admin');
  const records = [
    makePayment({ provider: 'cod', status: 'paid' }),
    makePayment({ provider: 'cod', status: 'paid' }),
    makePayment({ provider: 'sslcommerz', status: 'failed' }),
  ];
  const fake = makeStore({ profiles: [admin], payments: records });
  const service = createAdminService({ store: fake.store });
  const query = adminPaymentListQuerySchema.parse({
    page: '2',
    limit: '1',
    status: 'paid',
    provider: 'cod',
  });

  const result = await service.listPayments(admin._id!, query);

  assert.deepEqual(fake.captured.paymentFilter, { status: 'paid', provider: 'cod' });
  assert.equal(fake.captured.paymentSkip, 1);
  assert.equal(fake.captured.paymentLimit, 1);
  assert.equal(result.total, 2);
  assert.equal(result.totalPages, 2);
  assert.equal(result.items.length, 1);
  assert.equal('gatewayResponse' in result.items[0], false);
});

test('payment detail validates existence and returns only safe transaction fields', async () => {
  const admin = makeProfile('admin');
  const payment = makePayment();
  const fake = makeStore({ profiles: [admin], payments: [payment] });
  const service = createAdminService({ store: fake.store });

  const detail = await service.getPayment(admin._id!, payment._id!);

  assert.equal(detail.id, payment._id!.toHexString());
  assert.equal(detail.transactionId, payment.transactionId);
  assert.equal('gatewayResponse' in detail, false);
  await assert.rejects(
    service.getPayment(admin._id!, new ObjectId()),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 404
  );
});

test('manager approval and rejection only mutate manager approval fields', async () => {
  const admin = makeProfile('admin');
  const manager = makeProfile('store_manager', { isApproved: false });
  const customer = makeProfile('customer');
  const fake = makeStore({ profiles: [admin, manager, customer] });
  const service = createAdminService({ store: fake.store, now: () => fixedNow });

  const approved = await service.setManagerApproval(admin._id!, manager._id!, true);
  assert.equal(approved.isApproved, true);
  assert.equal(fake.captured.approval?.adminId.toHexString(), admin._id!.toHexString());
  assert.equal(fake.captured.approval?.now, fixedNow);
  assert.equal(manager.approvedBy?.toHexString(), admin._id!.toHexString());

  const previousApprover = manager.approvedBy;
  const previousApprovalDate = manager.approvedAt;
  const rejected = await service.setManagerApproval(admin._id!, manager._id!, false);
  assert.equal(rejected.isApproved, false);
  assert.equal(manager.approvedBy, previousApprover);
  assert.equal(manager.approvedAt, previousApprovalDate);
  assert.equal(manager.role, 'store_manager');

  await assert.rejects(
    service.setManagerApproval(admin._id!, customer._id!, true),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );
});

test('user activation preserves role and prevents admin self-deactivation', async () => {
  const admin = makeProfile('admin');
  const customer = makeProfile('customer');
  const fake = makeStore({ profiles: [admin, customer] });
  const service = createAdminService({ store: fake.store, now: () => fixedNow });

  await assert.rejects(
    service.setUserActive(admin._id!, admin._id!, false),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 403
  );

  const deactivated = await service.setUserActive(admin._id!, customer._id!, false);
  assert.equal(deactivated.isActive, false);
  assert.equal(deactivated.role, 'customer');
  assert.deepEqual(fake.captured.active, {
    id: customer._id,
    isActive: false,
    now: fixedNow,
  });

  const activated = await service.setUserActive(admin._id!, customer._id!, true);
  assert.equal(activated.isActive, true);
  assert.equal(activated.role, 'customer');
});
