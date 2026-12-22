import { Document, ObjectId } from 'mongodb';
import { orders, payments, products, profiles, stores } from '../db/collections.js';
import { OrderStatus, PaymentProvider, PaymentStatus, Profile, Store } from '../types/database.js';
import { ServiceError } from './serviceError.js';
import { nonNegativeInteger, toObjectId } from './serviceValidation.js';

const DEFAULT_LOW_STOCK_THRESHOLD = 10;
const DEFAULT_SALES_DAYS = 30;

export interface UserCounts {
  total: number;
  active: number;
  inactive: number;
  byRole: {
    customer: number;
    store_manager: number;
    admin: number;
  };
  pendingManagerApprovals: number;
}

export interface PaymentBucket {
  count: number;
  amount: number;
}

export interface PaymentSummary {
  totalTransactions: number;
  totalAmount: number;
  byStatus: Record<PaymentStatus, PaymentBucket>;
  byProvider: Record<PaymentProvider, PaymentBucket>;
}

export type OrderStatusCounts = Record<OrderStatus, number>;

export interface StoreSalesSummary {
  total: number;
  grossRevenue: number;
  paidRevenue: number;
  byStatus: OrderStatusCounts;
}

export interface DailySalesPoint {
  date: string;
  orders: number;
  revenue: number;
}

export interface PlatformStats {
  stores: {
    total: number;
    active: number;
    inactive: number;
  };
  products: {
    total: number;
    active: number;
    inactive: number;
    outOfStock: number;
  };
  orders: StoreSalesSummary;
  users: UserCounts;
  payments: PaymentSummary;
}

export interface StoreDashboardStats {
  storeId: ObjectId;
  storeName: string;
  products: {
    total: number;
    active: number;
    inactive: number;
    outOfStock: number;
    lowStock: number;
  };
  orders: StoreSalesSummary;
  payments: PaymentSummary;
  dailySales: DailySalesPoint[];
}

export interface DashboardIdentity {
  id: string;
  role: Profile['role'];
  isApproved: boolean;
  isActive: boolean;
}

export interface DashboardDataStore {
  findProfileById(profileId: ObjectId): Promise<Profile | null>;
  findProfileByBetterAuthId(betterAuthId: string): Promise<Profile | null>;
  findActiveOwnedStore(storeId: ObjectId, ownerId: ObjectId): Promise<Store | null>;
  aggregateProfiles(pipeline: Document[]): Promise<Document[]>;
  aggregateStores(pipeline: Document[]): Promise<Document[]>;
  aggregateProducts(pipeline: Document[]): Promise<Document[]>;
  aggregateOrders(pipeline: Document[]): Promise<Document[]>;
  aggregatePayments(pipeline: Document[]): Promise<Document[]>;
}

export interface DashboardServiceDependencies {
  store?: DashboardDataStore;
  now?: () => Date;
}

function roundMoney(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function safeCount(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return 0;
  return Math.trunc(value);
}

function emptyOrderStatusCounts(): OrderStatusCounts {
  return {
    pending: 0,
    confirmed: 0,
    processing: 0,
    ready_for_delivery: 0,
    out_for_delivery: 0,
    delivered: 0,
    cancelled: 0,
  };
}

function emptyPaymentSummary(): PaymentSummary {
  return {
    totalTransactions: 0,
    totalAmount: 0,
    byStatus: {
      pending: { count: 0, amount: 0 },
      paid: { count: 0, amount: 0 },
      failed: { count: 0, amount: 0 },
      refunded: { count: 0, amount: 0 },
    },
    byProvider: {
      cod: { count: 0, amount: 0 },
      sslcommerz: { count: 0, amount: 0 },
    },
  };
}

function emptyUserCounts(): UserCounts {
  return {
    total: 0,
    active: 0,
    inactive: 0,
    byRole: {
      customer: 0,
      store_manager: 0,
      admin: 0,
    },
    pendingManagerApprovals: 0,
  };
}

function wrapAggregationError(context: string, error: unknown): never {
  if (error instanceof ServiceError) throw error;
  throw new ServiceError(`Failed to aggregate ${context}`, 500);
}

function defaultDashboardDataStore(): DashboardDataStore {
  return {
    findProfileById: (profileId) => profiles().findOne({ _id: profileId }),
    findProfileByBetterAuthId: (betterAuthId) =>
      profiles().findOne(
        { betterAuthId },
        { projection: { _id: 1, role: 1, isApproved: 1, isActive: 1 } }
      ),
    findActiveOwnedStore: (storeId, ownerId) =>
      stores().findOne({ _id: storeId, ownerId, isActive: true }),
    aggregateProfiles: (pipeline) => profiles().aggregate(pipeline).toArray(),
    aggregateStores: (pipeline) => stores().aggregate(pipeline).toArray(),
    aggregateProducts: (pipeline) => products().aggregate(pipeline).toArray(),
    aggregateOrders: (pipeline) => orders().aggregate(pipeline).toArray(),
    aggregatePayments: (pipeline) => payments().aggregate(pipeline).toArray(),
  };
}

export function buildUserCountsPipeline(): Document[] {
  return [
    {
      $facet: {
        totals: [
          {
            $group: {
              _id: null,
              total: { $sum: 1 },
              active: { $sum: { $cond: ['$isActive', 1, 0] } },
              inactive: { $sum: { $cond: ['$isActive', 0, 1] } },
              pendingManagerApprovals: {
                $sum: {
                  $cond: [
                    {
                      $and: [{ $eq: ['$role', 'store_manager'] }, { $eq: ['$isApproved', false] }],
                    },
                    1,
                    0,
                  ],
                },
              },
            },
          },
        ],
        byRole: [
          {
            $group: {
              _id: '$role',
              count: { $sum: 1 },
            },
          },
        ],
      },
    },
  ];
}

export function buildStoreCountsPipeline(): Document[] {
  return [
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        active: { $sum: { $cond: ['$isActive', 1, 0] } },
        inactive: { $sum: { $cond: ['$isActive', 0, 1] } },
      },
    },
  ];
}

export function buildProductCountsPipeline(
  storeId?: ObjectId,
  lowStockThreshold: number = DEFAULT_LOW_STOCK_THRESHOLD
): Document[] {
  const pipeline: Document[] = [];
  if (storeId) {
    pipeline.push({ $match: { storeId } });
  }
  pipeline.push({
    $group: {
      _id: null,
      total: { $sum: 1 },
      active: { $sum: { $cond: ['$isActive', 1, 0] } },
      inactive: { $sum: { $cond: ['$isActive', 0, 1] } },
      outOfStock: { $sum: { $cond: [{ $lte: ['$stock', 0] }, 1, 0] } },
      lowStock: {
        $sum: {
          $cond: [
            {
              $and: [{ $gt: ['$stock', 0] }, { $lt: ['$stock', lowStockThreshold] }],
            },
            1,
            0,
          ],
        },
      },
    },
  });
  return pipeline;
}

export function buildOrderSummaryPipeline(storeId?: ObjectId): Document[] {
  const pipeline: Document[] = [];
  if (storeId) {
    pipeline.push({ $match: { storeId } });
  }
  pipeline.push({
    $facet: {
      totals: [
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            grossRevenue: {
              $sum: { $cond: [{ $ne: ['$status', 'cancelled'] }, '$total', 0] },
            },
            paidRevenue: {
              $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, '$total', 0] },
            },
          },
        },
      ],
      byStatus: [
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
          },
        },
      ],
    },
  });
  return pipeline;
}

export function buildDailySalesPipeline(storeId: ObjectId, since: Date): Document[] {
  return [
    {
      $match: {
        storeId,
        status: { $ne: 'cancelled' },
        createdAt: { $gte: since },
      },
    },
    {
      $group: {
        _id: {
          $dateToString: { format: '%Y-%m-%d', date: '$createdAt' },
        },
        orders: { $sum: 1 },
        revenue: { $sum: '$total' },
      },
    },
    { $sort: { _id: 1 } },
  ];
}

export function buildPaymentSummaryPipeline(storeId?: ObjectId): Document[] {
  const pipeline: Document[] = [];
  if (storeId) {
    pipeline.push({ $match: { storeId } });
  }
  pipeline.push({
    $facet: {
      totals: [
        {
          $group: {
            _id: null,
            totalTransactions: { $sum: 1 },
            totalAmount: { $sum: '$amount' },
          },
        },
      ],
      byStatus: [
        {
          $group: {
            _id: '$status',
            count: { $sum: 1 },
            amount: { $sum: '$amount' },
          },
        },
      ],
      byProvider: [
        {
          $group: {
            _id: '$provider',
            count: { $sum: 1 },
            amount: { $sum: '$amount' },
          },
        },
      ],
    },
  });
  return pipeline;
}

function parseUserCounts(rows: Document[]): UserCounts {
  const result = emptyUserCounts();
  const facet = rows[0] as { totals?: Document[]; byRole?: Document[] } | undefined;
  const totalRow = facet?.totals?.[0];
  if (totalRow) {
    result.total = safeCount(totalRow.total);
    result.active = safeCount(totalRow.active);
    result.inactive = safeCount(totalRow.inactive);
    result.pendingManagerApprovals = safeCount(totalRow.pendingManagerApprovals);
  }
  for (const row of facet?.byRole ?? []) {
    const role: unknown = row._id;
    if (role === 'customer' || role === 'store_manager' || role === 'admin') {
      result.byRole[role] = safeCount(row.count);
    }
  }
  return result;
}

function parseOrderSummary(rows: Document[]): StoreSalesSummary {
  const byStatus = emptyOrderStatusCounts();
  const facet = rows[0] as { totals?: Document[]; byStatus?: Document[] } | undefined;
  const totalRow = facet?.totals?.[0];
  for (const row of facet?.byStatus ?? []) {
    if (typeof row._id === 'string' && row._id in byStatus) {
      byStatus[row._id as OrderStatus] = safeCount(row.count);
    }
  }
  return {
    total: safeCount(totalRow?.total),
    grossRevenue: roundMoney(totalRow?.grossRevenue),
    paidRevenue: roundMoney(totalRow?.paidRevenue),
    byStatus,
  };
}

function parsePaymentSummary(rows: Document[]): PaymentSummary {
  const result = emptyPaymentSummary();
  const facet = rows[0] as
    { totals?: Document[]; byStatus?: Document[]; byProvider?: Document[] } | undefined;
  const totalRow = facet?.totals?.[0];
  if (totalRow) {
    result.totalTransactions = safeCount(totalRow.totalTransactions);
    result.totalAmount = roundMoney(totalRow.totalAmount);
  }
  for (const row of facet?.byStatus ?? []) {
    if (typeof row._id === 'string' && row._id in result.byStatus) {
      result.byStatus[row._id as PaymentStatus] = {
        count: safeCount(row.count),
        amount: roundMoney(row.amount),
      };
    }
  }
  for (const row of facet?.byProvider ?? []) {
    const provider: unknown = row._id;
    if (provider === 'cod' || provider === 'sslcommerz') {
      result.byProvider[provider] = {
        count: safeCount(row.count),
        amount: roundMoney(row.amount),
      };
    }
  }
  return result;
}

export function createDashboardService(dependencies: DashboardServiceDependencies = {}) {
  const store = dependencies.store ?? defaultDashboardDataStore();
  const now = dependencies.now ?? (() => new Date());

  async function requireAdmin(adminProfileId: ObjectId | string): Promise<Profile> {
    const id = toObjectId(adminProfileId, 'Admin profile ID');
    const profile = await store.findProfileById(id);
    if (!profile || !profile.isActive || profile.role !== 'admin') {
      throw new ServiceError('Active admin profile required', 403);
    }
    return profile;
  }

  async function getDashboardIdentity(betterAuthId: string): Promise<DashboardIdentity> {
    if (!betterAuthId) {
      throw new ServiceError('Authenticated user ID is required', 401);
    }

    const profile = await store.findProfileByBetterAuthId(betterAuthId);
    if (!profile?._id) {
      throw new ServiceError('Profile not found', 403);
    }

    return {
      id: profile._id.toHexString(),
      role: profile.role,
      isApproved: profile.isApproved,
      isActive: profile.isActive,
    };
  }

  async function requireStoreManagerStore(managerProfileId: ObjectId | string): Promise<Store> {
    const id = toObjectId(managerProfileId, 'Store manager profile ID');
    const manager = await store.findProfileById(id);
    if (!manager || !manager.isActive || manager.role !== 'store_manager' || !manager.isApproved) {
      throw new ServiceError('Approved active store manager profile required', 403);
    }
    if (!manager.storeId) {
      throw new ServiceError('No store is assigned to this manager', 404);
    }
    const ownedStore = await store.findActiveOwnedStore(manager.storeId, id);
    if (!ownedStore?._id) {
      throw new ServiceError('No active store is owned by this manager', 403);
    }
    return ownedStore;
  }

  async function getUserCountsInternal(): Promise<UserCounts> {
    try {
      const rows = await store.aggregateProfiles(buildUserCountsPipeline());
      return parseUserCounts(rows);
    } catch (error) {
      wrapAggregationError('user counts', error);
    }
  }

  async function getPaymentSummaryInternal(storeId?: ObjectId): Promise<PaymentSummary> {
    try {
      const rows = await store.aggregatePayments(buildPaymentSummaryPipeline(storeId));
      return parsePaymentSummary(rows);
    } catch (error) {
      wrapAggregationError('payment summary', error);
    }
  }

  async function getUserCounts(adminProfileId: ObjectId | string): Promise<UserCounts> {
    await requireAdmin(adminProfileId);
    return getUserCountsInternal();
  }

  async function getPaymentTransactionSummary(
    requesterProfileId: ObjectId | string,
    options: { role: 'admin' | 'store_manager' }
  ): Promise<PaymentSummary> {
    if (options.role === 'admin') {
      await requireAdmin(requesterProfileId);
      return getPaymentSummaryInternal();
    }
    const ownedStore = await requireStoreManagerStore(requesterProfileId);
    return getPaymentSummaryInternal(ownedStore._id!);
  }

  async function getPlatformStats(adminProfileId: ObjectId | string): Promise<PlatformStats> {
    await requireAdmin(adminProfileId);

    try {
      const [storeRows, productRows, orderRows, users, paymentSummary] = await Promise.all([
        store.aggregateStores(buildStoreCountsPipeline()),
        store.aggregateProducts(buildProductCountsPipeline()),
        store.aggregateOrders(buildOrderSummaryPipeline()),
        getUserCountsInternal(),
        getPaymentSummaryInternal(),
      ]);

      const storeRow = storeRows[0];
      const productRow = productRows[0];

      return {
        stores: {
          total: safeCount(storeRow?.total),
          active: safeCount(storeRow?.active),
          inactive: safeCount(storeRow?.inactive),
        },
        products: {
          total: safeCount(productRow?.total),
          active: safeCount(productRow?.active),
          inactive: safeCount(productRow?.inactive),
          outOfStock: safeCount(productRow?.outOfStock),
        },
        orders: parseOrderSummary(orderRows),
        users,
        payments: paymentSummary,
      };
    } catch (error) {
      wrapAggregationError('platform statistics', error);
    }
  }

  async function getStoreDashboardStats(
    managerProfileId: ObjectId | string,
    options: { lowStockThreshold?: number; salesDays?: number } = {}
  ): Promise<StoreDashboardStats> {
    const ownedStore = await requireStoreManagerStore(managerProfileId);
    const storeId = ownedStore._id!;
    const lowStockThreshold = nonNegativeInteger(
      options.lowStockThreshold ?? DEFAULT_LOW_STOCK_THRESHOLD,
      'Low stock threshold'
    );
    const salesDays = nonNegativeInteger(options.salesDays ?? DEFAULT_SALES_DAYS, 'Sales days');
    const since = new Date(now().getTime() - salesDays * 24 * 60 * 60 * 1000);

    try {
      const [productRows, orderRows, paymentSummary, dailyRows] = await Promise.all([
        store.aggregateProducts(buildProductCountsPipeline(storeId, lowStockThreshold)),
        store.aggregateOrders(buildOrderSummaryPipeline(storeId)),
        getPaymentSummaryInternal(storeId),
        store.aggregateOrders(buildDailySalesPipeline(storeId, since)),
      ]);

      const productRow = productRows[0];
      const dailySales: DailySalesPoint[] = dailyRows
        .filter((row) => typeof row._id === 'string')
        .map((row) => ({
          date: row._id as string,
          orders: safeCount(row.orders),
          revenue: roundMoney(row.revenue),
        }));

      return {
        storeId,
        storeName: ownedStore.name,
        products: {
          total: safeCount(productRow?.total),
          active: safeCount(productRow?.active),
          inactive: safeCount(productRow?.inactive),
          outOfStock: safeCount(productRow?.outOfStock),
          lowStock: safeCount(productRow?.lowStock),
        },
        orders: parseOrderSummary(orderRows),
        payments: paymentSummary,
        dailySales,
      };
    } catch (error) {
      wrapAggregationError('store dashboard statistics', error);
    }
  }

  return {
    getDashboardIdentity,
    getPlatformStats,
    getStoreDashboardStats,
    getUserCounts,
    getPaymentTransactionSummary,
  };
}

const defaultDashboardService = createDashboardService();

export const getPlatformStats = defaultDashboardService.getPlatformStats;
export const getDashboardIdentity = defaultDashboardService.getDashboardIdentity;
export const getStoreDashboardStats = defaultDashboardService.getStoreDashboardStats;
export const getUserCounts = defaultDashboardService.getUserCounts;
export const getPaymentTransactionSummary = defaultDashboardService.getPaymentTransactionSummary;
