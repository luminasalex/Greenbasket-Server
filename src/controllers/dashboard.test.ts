import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { createDashboardController } from './dashboard.js';
import dashboardRouter from '../routes/dashboard.js';
import { authenticate } from '../middleware/auth.js';
import {
  getDashboardIdentity,
  getPaymentTransactionSummary,
  getPlatformStats,
  getStoreDashboardStats,
  getUserCounts,
} from '../services/dashboardService.js';
import { getOrdersByUser } from '../services/orderService.js';
import { ServiceError } from '../services/serviceError.js';
import { Order } from '../types/database.js';
import {
  customerDashboardOrdersQuerySchema,
  storeDashboardQuerySchema,
} from '../validators/schemas.js';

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

function makeRequest(
  profile:
    { _id: ObjectId; role: 'admin' | 'store_manager' | 'customer'; isActive: boolean } | undefined,
  query: Record<string, string> = {}
): Request {
  return {
    profile,
    query,
  } as unknown as Request;
}

function makeOrder(userId: ObjectId, overrides: Partial<Order> = {}): Order {
  return {
    _id: new ObjectId(),
    userId,
    storeId: new ObjectId(),
    items: [],
    subtotal: 20,
    tax: 1,
    shippingFee: 5,
    discount: 0,
    total: 26,
    status: 'delivered',
    paymentStatus: 'paid',
    paymentProvider: 'cod',
    address: {},
    createdAt: new Date('2026-12-20T00:00:00.000Z'),
    updatedAt: new Date('2026-12-20T00:00:00.000Z'),
    ...overrides,
  };
}

test('dashboardController.getMe uses the verified Better Auth user ID and returns minimal profile data', async () => {
  const authUserId = 'better-auth-user-123';
  const identity = {
    id: new ObjectId().toHexString(),
    role: 'store_manager' as const,
    isApproved: false,
    isActive: true,
  };
  let receivedAuthUserId: string | undefined;
  const controller = createDashboardController({
    getDashboardIdentity: mock.fn(async (id: string) => {
      receivedAuthUserId = id;
      return identity;
    }) as unknown as typeof getDashboardIdentity,
  });

  const req = {
    user: { id: authUserId },
    body: { role: 'admin', isApproved: true, id: 'forged-profile-id' },
    query: { role: 'admin' },
  } as unknown as Request;
  const res = mockResponse();

  await controller.getMe(req, res as unknown as Response);

  assert.equal(receivedAuthUserId, authUserId);
  assert.deepEqual((res.body as { data: unknown }).data, identity);
});

test('dashboardController.getMe returns 401 if its verified session user is absent', async () => {
  const controller = createDashboardController();

  await assert.rejects(
    controller.getMe({} as Request, mockResponse() as unknown as Response),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 401
  );
});

test('admin dashboard handlers use the session admin profile ID', async () => {
  const adminId = new ObjectId();
  const calls: string[] = [];

  const controller = createDashboardController({
    getPlatformStats: mock.fn(async (id: ObjectId | string) => {
      assert.equal(String(id), adminId.toHexString());
      calls.push('stats');
      return { stores: { total: 2, active: 2, inactive: 0 } };
    }) as unknown as typeof getPlatformStats,
    getUserCounts: mock.fn(async (id: ObjectId | string) => {
      assert.equal(String(id), adminId.toHexString());
      calls.push('users');
      return { total: 10 };
    }) as unknown as typeof getUserCounts,
    getPaymentTransactionSummary: mock.fn(
      async (id: ObjectId | string, options: { role: 'admin' | 'store_manager' }) => {
        assert.equal(String(id), adminId.toHexString());
        assert.equal(options.role, 'admin');
        calls.push('payments');
        return { totalTransactions: 5, totalAmount: 100 };
      }
    ) as unknown as typeof getPaymentTransactionSummary,
  });

  const req = makeRequest({ _id: adminId, role: 'admin', isActive: true });
  const statsRes = mockResponse();
  const usersRes = mockResponse();
  const paymentsRes = mockResponse();

  await controller.getAdminStats(req, statsRes as unknown as Response);
  await controller.getAdminUsers(req, usersRes as unknown as Response);
  await controller.getAdminPayments(req, paymentsRes as unknown as Response);

  assert.equal(statsRes.statusCode, 200);
  assert.equal(usersRes.statusCode, 200);
  assert.equal(paymentsRes.statusCode, 200);
  assert.deepEqual(calls, ['stats', 'users', 'payments']);
});

test('store manager dashboard handlers pass session manager ID and salesDays/lowStockThreshold', async () => {
  const managerId = new ObjectId();
  const storeId = new ObjectId();
  const storeStatsFixture = {
    storeId,
    storeName: 'Fresh Mart',
    products: { total: 5, active: 5, inactive: 0, outOfStock: 0, lowStock: 1 },
    orders: {
      total: 2,
      grossRevenue: 50,
      paidRevenue: 25,
      byStatus: {
        pending: 1,
        confirmed: 0,
        processing: 0,
        ready_for_delivery: 0,
        out_for_delivery: 0,
        delivered: 1,
        cancelled: 0,
      },
    },
    payments: {
      totalTransactions: 2,
      totalAmount: 50,
      byStatus: {
        pending: { count: 1, amount: 25 },
        paid: { count: 1, amount: 25 },
        failed: { count: 0, amount: 0 },
        refunded: { count: 0, amount: 0 },
      },
      byProvider: {
        cod: { count: 2, amount: 50 },
        sslcommerz: { count: 0, amount: 0 },
      },
    },
    dailySales: [{ date: '2026-12-20', orders: 2, revenue: 50 }],
  };

  let receivedOptions: unknown;
  const controller = createDashboardController({
    getStoreDashboardStats: mock.fn(async (id: ObjectId | string, options: unknown) => {
      assert.equal(String(id), managerId.toHexString());
      receivedOptions = options;
      return storeStatsFixture;
    }) as unknown as typeof getStoreDashboardStats,
    getPaymentTransactionSummary: mock.fn(
      async (id: ObjectId | string, options: { role: 'admin' | 'store_manager' }) => {
        assert.equal(String(id), managerId.toHexString());
        assert.equal(options.role, 'store_manager');
        return storeStatsFixture.payments;
      }
    ) as unknown as typeof getPaymentTransactionSummary,
  });

  const statsRes = mockResponse();
  await controller.getManagerStats(
    makeRequest(
      { _id: managerId, role: 'store_manager', isActive: true },
      { lowStockThreshold: '5', salesDays: '14' }
    ),
    statsRes as unknown as Response
  );
  assert.equal(statsRes.statusCode, 200);
  assert.deepEqual(receivedOptions, { lowStockThreshold: 5, salesDays: 14 });

  const salesRes = mockResponse();
  await controller.getManagerSales(
    makeRequest({ _id: managerId, role: 'store_manager', isActive: true }, { salesDays: '7' }),
    salesRes as unknown as Response
  );
  const salesData = (salesRes.body as { data: Record<string, unknown> }).data;
  assert.equal(salesRes.statusCode, 200);
  assert.equal(salesData.storeName, 'Fresh Mart');
  assert.deepEqual(salesData.dailySales, storeStatsFixture.dailySales);
  assert.equal(salesData.products, undefined);

  const paymentsRes = mockResponse();
  await controller.getManagerPayments(
    makeRequest({ _id: managerId, role: 'store_manager', isActive: true }),
    paymentsRes as unknown as Response
  );
  assert.equal(paymentsRes.statusCode, 200);
});

test('customer overview and orders handlers summarize and paginate only session customer orders', async () => {
  const customerId = new ObjectId();
  const sampleOrders = [
    makeOrder(customerId, { total: 30, status: 'delivered', paymentStatus: 'paid' }),
    makeOrder(customerId, { total: 20, status: 'pending', paymentStatus: 'pending' }),
    makeOrder(customerId, { total: 15, status: 'cancelled', paymentStatus: 'failed' }),
  ];

  const controller = createDashboardController({
    getOrdersByUser: mock.fn(async (id: ObjectId) => {
      assert.equal(id.toHexString(), customerId.toHexString());
      return sampleOrders;
    }) as unknown as typeof getOrdersByUser,
  });

  const overviewRes = mockResponse();
  await controller.getCustomerOverview(
    makeRequest({ _id: customerId, role: 'customer', isActive: true }, { page: '1', limit: '2' }),
    overviewRes as unknown as Response
  );
  assert.equal(overviewRes.statusCode, 200);
  const overviewData = (
    overviewRes.body as {
      data: {
        overview: { totalOrders: number; totalSpent: number; pendingPayments: number };
        recentOrders: Order[];
        pagination: { total: number; page: number; limit: number; totalPages: number };
      };
    }
  ).data;
  assert.equal(overviewData.overview.totalOrders, 3);
  assert.equal(overviewData.overview.totalSpent, 30);
  assert.equal(overviewData.overview.pendingPayments, 1);
  assert.equal(overviewData.recentOrders.length, 2);
  assert.deepEqual(overviewData.pagination, {
    total: 3,
    page: 1,
    limit: 2,
    totalPages: 2,
  });

  const ordersRes = mockResponse();
  await controller.getCustomerOrders(
    makeRequest({ _id: customerId, role: 'customer', isActive: true }, { page: '2', limit: '2' }),
    ordersRes as unknown as Response
  );
  const ordersData = (ordersRes.body as { data: { orders: Order[]; page: number } }).data;
  assert.equal(ordersRes.statusCode, 200);
  assert.equal(ordersData.page, 2);
  assert.equal(ordersData.orders.length, 1);
});

test('missing session profile fails with 401 ServiceError', async () => {
  const controller = createDashboardController();
  await assert.rejects(
    controller.getAdminStats(makeRequest(undefined), mockResponse() as unknown as Response),
    (err: unknown) => err instanceof ServiceError && err.statusCode === 401
  );
});

test('inactive dashboard profiles are rejected before dashboard data is fetched', async () => {
  const customerId = new ObjectId();
  const fetchOrders = mock.fn(async () => [] as Order[]);
  const controller = createDashboardController({
    getOrdersByUser: fetchOrders as unknown as typeof getOrdersByUser,
  });

  await assert.rejects(
    controller.getCustomerOverview(
      makeRequest({ _id: customerId, role: 'customer', isActive: false }),
      mockResponse() as unknown as Response
    ),
    (err: unknown) => err instanceof ServiceError && err.statusCode === 403
  );
  assert.equal(fetchOrders.mock.callCount(), 0);
});

test('dashboard query schemas reject invalid bounds', () => {
  assert.equal(storeDashboardQuerySchema.safeParse({ salesDays: '0' }).success, false);
  assert.equal(storeDashboardQuerySchema.safeParse({ salesDays: '400' }).success, false);
  assert.equal(storeDashboardQuerySchema.safeParse({ lowStockThreshold: '-1' }).success, false);
  assert.equal(customerDashboardOrdersQuerySchema.safeParse({ page: '0' }).success, false);
  assert.equal(customerDashboardOrdersQuerySchema.safeParse({ limit: '100' }).success, false);
});

test('dashboard router registers all admin, manager, and customer routes with guards', () => {
  const registered = dashboardRouter.stack
    .filter((layer) => layer.route)
    .map((layer) => ({
      path: layer.route!.path,
      middlewareCount: layer.route!.stack.length,
    }));

  const paths = registered.map((r) => r.path);
  assert.deepEqual(paths, [
    '/me',
    '/admin/stats',
    '/admin/users',
    '/admin/payments',
    '/manager/stats',
    '/manager/sales',
    '/manager/payments',
    '/customer/overview',
    '/customer/orders',
  ]);

  // Every route must include auth + role/approval middleware before handler
  for (const route of registered) {
    assert.ok(
      route.middlewareCount >= (route.path === '/me' ? 2 : 3),
      `Expected guards on ${route.path}`
    );
  }

  const meRoute = dashboardRouter.stack.find((layer) => layer.route?.path === '/me');
  assert.ok(meRoute);
  assert.equal(meRoute.route!.stack[0]?.handle, authenticate);
});
