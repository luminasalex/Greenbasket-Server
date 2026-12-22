import { Filter, ObjectId, UpdateFilter } from 'mongodb';
import { payments, profiles } from '../db/collections.js';
import { Payment, Profile } from '../types/database.js';
import { AdminPaymentListQuery, AdminUserListQuery } from '../validators/schemas.js';
import { ServiceError } from './serviceError.js';
import { toObjectId } from './serviceValidation.js';

export interface AdminUserRecord {
  id: string;
  email: string;
  name: string;
  role: Profile['role'];
  isActive: boolean;
  isApproved: boolean;
  createdAt: Date;
  updatedAt: Date;
  approvedAt?: Date;
}

export interface AdminPaymentRecord {
  id: string;
  orderId: string;
  userId: string;
  storeId: string;
  amount: number;
  currency: string;
  status: Payment['status'];
  provider: Payment['provider'];
  transactionId?: string;
  cardType?: string;
  cardBrand?: string;
  storeAmount?: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface AdminPage<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface AdminDataStore {
  findProfileById(id: ObjectId): Promise<Profile | null>;
  listProfiles(filter: Filter<Profile>, skip: number, limit: number): Promise<Profile[]>;
  countProfiles(filter: Filter<Profile>): Promise<number>;
  setManagerApproval(
    id: ObjectId,
    adminId: ObjectId,
    isApproved: boolean,
    now: Date
  ): Promise<Profile | null>;
  setUserActive(id: ObjectId, isActive: boolean, now: Date): Promise<Profile | null>;
  listPayments(filter: Filter<Payment>, skip: number, limit: number): Promise<Payment[]>;
  countPayments(filter: Filter<Payment>): Promise<number>;
  findPaymentById(id: ObjectId): Promise<Payment | null>;
}

const profileProjection = {
  _id: 1,
  email: 1,
  name: 1,
  role: 1,
  isActive: 1,
  isApproved: 1,
  createdAt: 1,
  updatedAt: 1,
  approvedAt: 1,
};

const paymentProjection = {
  _id: 1,
  orderId: 1,
  userId: 1,
  storeId: 1,
  amount: 1,
  currency: 1,
  status: 1,
  provider: 1,
  transactionId: 1,
  cardType: 1,
  cardBrand: 1,
  storeAmount: 1,
  createdAt: 1,
  updatedAt: 1,
};

function createDefaultStore(): AdminDataStore {
  return {
    findProfileById: (id) => profiles().findOne({ _id: id }),
    listProfiles: (filter, skip, limit) =>
      profiles()
        .find(filter, { projection: profileProjection })
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
    countProfiles: (filter) => profiles().countDocuments(filter),
    async setManagerApproval(id, adminId, isApproved, now) {
      const update: UpdateFilter<Profile> = isApproved
        ? { $set: { isApproved, approvedBy: adminId, approvedAt: now, updatedAt: now } }
        : { $set: { isApproved, updatedAt: now } };
      return profiles().findOneAndUpdate({ _id: id, role: 'store_manager' }, update, {
        returnDocument: 'after',
      });
    },
    async setUserActive(id, isActive, now) {
      return profiles().findOneAndUpdate(
        { _id: id },
        { $set: { isActive, updatedAt: now } },
        { returnDocument: 'after' }
      );
    },
    listPayments: (filter, skip, limit) =>
      payments()
        .find(filter, { projection: paymentProjection })
        .sort({ createdAt: -1, _id: -1 })
        .skip(skip)
        .limit(limit)
        .toArray(),
    countPayments: (filter) => payments().countDocuments(filter),
    findPaymentById: (id) => payments().findOne({ _id: id }, { projection: paymentProjection }),
  };
}

function toAdminUserRecord(profile: Profile): AdminUserRecord {
  if (!profile._id) throw new ServiceError('Profile record is missing its ID', 500);
  return {
    id: profile._id.toHexString(),
    email: profile.email,
    name: profile.name,
    role: profile.role,
    isActive: profile.isActive,
    isApproved: profile.isApproved,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
    ...(profile.approvedAt ? { approvedAt: profile.approvedAt } : {}),
  };
}

function toAdminPaymentRecord(payment: Payment): AdminPaymentRecord {
  if (!payment._id) throw new ServiceError('Payment record is missing its ID', 500);
  return {
    id: payment._id.toHexString(),
    orderId: payment.orderId.toHexString(),
    userId: payment.userId.toHexString(),
    storeId: payment.storeId.toHexString(),
    amount: payment.amount,
    currency: payment.currency,
    status: payment.status,
    provider: payment.provider,
    ...(payment.transactionId ? { transactionId: payment.transactionId } : {}),
    ...(payment.cardType ? { cardType: payment.cardType } : {}),
    ...(payment.cardBrand ? { cardBrand: payment.cardBrand } : {}),
    ...(payment.storeAmount !== undefined ? { storeAmount: payment.storeAmount } : {}),
    createdAt: payment.createdAt,
    updatedAt: payment.updatedAt,
  };
}

function pageResult<T>(items: T[], page: number, limit: number, total: number): AdminPage<T> {
  return {
    items,
    page,
    limit,
    total,
    totalPages: Math.ceil(total / limit),
  };
}

export function createAdminService(
  dependencies: { store?: AdminDataStore; now?: () => Date } = {}
) {
  const store = dependencies.store ?? createDefaultStore();
  const now = dependencies.now ?? (() => new Date());

  async function requireAdmin(adminProfileId: ObjectId | string): Promise<ObjectId> {
    const id = toObjectId(adminProfileId, 'Admin profile ID');
    const profile = await store.findProfileById(id);
    if (!profile || profile.role !== 'admin' || !profile.isActive) {
      throw new ServiceError('Active admin profile required', 403);
    }
    return id;
  }

  return {
    async listUsers(
      adminProfileId: ObjectId | string,
      query: AdminUserListQuery
    ): Promise<AdminPage<AdminUserRecord>> {
      await requireAdmin(adminProfileId);
      const filter: Filter<Profile> = {};
      if (query.role) filter.role = query.role;
      if (query.isActive !== undefined) filter.isActive = query.isActive;
      if (query.isApproved !== undefined) filter.isApproved = query.isApproved;

      const skip = (query.page - 1) * query.limit;
      const [profilesPage, total] = await Promise.all([
        store.listProfiles(filter, skip, query.limit),
        store.countProfiles(filter),
      ]);
      return pageResult(profilesPage.map(toAdminUserRecord), query.page, query.limit, total);
    },

    async listPayments(
      adminProfileId: ObjectId | string,
      query: AdminPaymentListQuery
    ): Promise<AdminPage<AdminPaymentRecord>> {
      await requireAdmin(adminProfileId);
      const filter: Filter<Payment> = {};
      if (query.status) filter.status = query.status;
      if (query.provider) filter.provider = query.provider;

      const skip = (query.page - 1) * query.limit;
      const [paymentsPage, total] = await Promise.all([
        store.listPayments(filter, skip, query.limit),
        store.countPayments(filter),
      ]);
      return pageResult(paymentsPage.map(toAdminPaymentRecord), query.page, query.limit, total);
    },

    async getPayment(
      adminProfileId: ObjectId | string,
      paymentId: ObjectId | string
    ): Promise<AdminPaymentRecord> {
      await requireAdmin(adminProfileId);
      const id = toObjectId(paymentId, 'Payment ID');
      const payment = await store.findPaymentById(id);
      if (!payment) throw new ServiceError('Payment not found', 404);
      return toAdminPaymentRecord(payment);
    },

    async setManagerApproval(
      adminProfileId: ObjectId | string,
      profileId: ObjectId | string,
      isApproved: boolean
    ): Promise<AdminUserRecord> {
      const adminId = await requireAdmin(adminProfileId);
      const id = toObjectId(profileId, 'User ID');
      const target = await store.findProfileById(id);
      if (!target) throw new ServiceError('User not found', 404);
      if (target.role !== 'store_manager') {
        throw new ServiceError('Only store manager accounts can be approved or rejected', 409);
      }
      if (target.isApproved === isApproved) return toAdminUserRecord(target);

      const updated = await store.setManagerApproval(id, adminId, isApproved, now());
      if (!updated) throw new ServiceError('Manager profile changed during update', 409);
      return toAdminUserRecord(updated);
    },

    async setUserActive(
      adminProfileId: ObjectId | string,
      profileId: ObjectId | string,
      isActive: boolean
    ): Promise<AdminUserRecord> {
      const adminId = await requireAdmin(adminProfileId);
      const id = toObjectId(profileId, 'User ID');
      if (id.equals(adminId) && !isActive) {
        throw new ServiceError('Admins cannot deactivate their own account', 403);
      }

      const target = await store.findProfileById(id);
      if (!target) throw new ServiceError('User not found', 404);
      if (target.isActive === isActive) return toAdminUserRecord(target);

      const updated = await store.setUserActive(id, isActive, now());
      if (!updated) throw new ServiceError('User profile changed during update', 409);
      return toAdminUserRecord(updated);
    },
  };
}

export const adminService = createAdminService();
