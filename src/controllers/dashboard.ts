import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess } from '../lib/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import {
  getDashboardIdentity,
  getPaymentTransactionSummary,
  getPlatformStats,
  getStoreDashboardStats,
  getUserCounts,
  OrderStatusCounts,
} from '../services/dashboardService.js';
import { getOrdersByUser } from '../services/orderService.js';
import { ServiceError } from '../services/serviceError.js';
import { Order } from '../types/database.js';
import {
  customerDashboardOrdersQuerySchema,
  storeDashboardQuerySchema,
} from '../validators/schemas.js';

function sessionProfileId(req: Request): ObjectId {
  const profile = (req as AuthenticatedRequest).profile;
  if (!profile || !profile._id) {
    throw new ServiceError('Authenticated profile is missing', 401);
  }
  if (!profile.isActive) {
    throw new ServiceError('Active profile required', 403);
  }
  return profile._id;
}

function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

function summarizeCustomerOrders(orderList: readonly Order[]) {
  const byStatus: OrderStatusCounts = {
    pending: 0,
    confirmed: 0,
    processing: 0,
    ready_for_delivery: 0,
    out_for_delivery: 0,
    delivered: 0,
    cancelled: 0,
  };
  let totalSpentCents = 0;
  let pendingPayments = 0;

  for (const order of orderList) {
    byStatus[order.status] = (byStatus[order.status] ?? 0) + 1;
    if (
      order.status !== 'cancelled' &&
      order.paymentStatus === 'paid' &&
      Number.isFinite(order.total)
    ) {
      totalSpentCents += Math.round(order.total * 100);
    }
    if (order.paymentStatus === 'pending' && order.status !== 'cancelled') {
      pendingPayments += 1;
    }
  }

  return {
    totalOrders: orderList.length,
    totalSpent: roundMoney(totalSpentCents / 100),
    pendingPayments,
    byStatus,
  };
}

function paginateOrders(orderList: readonly Order[], page: number, limit: number) {
  const total = orderList.length;
  const totalPages = total === 0 ? 0 : Math.ceil(total / limit);
  const start = (page - 1) * limit;
  const orders = orderList.slice(start, start + limit);
  return { orders, total, page, limit, totalPages };
}

export function createDashboardController(
  services: {
    getDashboardIdentity?: typeof getDashboardIdentity;
    getPlatformStats?: typeof getPlatformStats;
    getUserCounts?: typeof getUserCounts;
    getPaymentTransactionSummary?: typeof getPaymentTransactionSummary;
    getStoreDashboardStats?: typeof getStoreDashboardStats;
    getOrdersByUser?: typeof getOrdersByUser;
  } = {}
) {
  const {
    getDashboardIdentity: fetchDashboardIdentity = getDashboardIdentity,
    getPlatformStats: fetchPlatformStats = getPlatformStats,
    getUserCounts: fetchUserCounts = getUserCounts,
    getPaymentTransactionSummary: fetchPaymentSummary = getPaymentTransactionSummary,
    getStoreDashboardStats: fetchStoreStats = getStoreDashboardStats,
    getOrdersByUser: fetchCustomerOrders = getOrdersByUser,
  } = services;

  return {
    /** Any authenticated user: return minimal authoritative dashboard identity. */
    getMe: async (req: Request, res: Response): Promise<Response> => {
      const user = (req as AuthenticatedRequest).user;
      if (!user?.id) {
        throw new ServiceError('Authenticated user is missing', 401);
      }
      const identity = await fetchDashboardIdentity(user.id);
      return sendSuccess(res, identity, 'Dashboard identity retrieved');
    },

    /** Admin: platform-wide overview statistics. */
    getAdminStats: async (req: Request, res: Response): Promise<Response> => {
      const stats = await fetchPlatformStats(sessionProfileId(req));
      return sendSuccess(res, stats, 'Admin dashboard statistics retrieved');
    },

    /** Admin: user counts by role and approval status. */
    getAdminUsers: async (req: Request, res: Response): Promise<Response> => {
      const counts = await fetchUserCounts(sessionProfileId(req));
      return sendSuccess(res, counts, 'User counts retrieved');
    },

    /** Admin: platform-wide payment transaction summary. */
    getAdminPayments: async (req: Request, res: Response): Promise<Response> => {
      const summary = await fetchPaymentSummary(sessionProfileId(req), { role: 'admin' });
      return sendSuccess(res, summary, 'Payment summary retrieved');
    },

    /** Store manager: own-store dashboard statistics. */
    getManagerStats: async (req: Request, res: Response): Promise<Response> => {
      const query = storeDashboardQuerySchema.parse(req.query);
      const stats = await fetchStoreStats(sessionProfileId(req), query);
      return sendSuccess(res, stats, 'Store dashboard statistics retrieved');
    },

    /** Store manager: own-store sales summary and daily sales series. */
    getManagerSales: async (req: Request, res: Response): Promise<Response> => {
      const query = storeDashboardQuerySchema.parse(req.query);
      const stats = await fetchStoreStats(sessionProfileId(req), query);
      return sendSuccess(
        res,
        {
          storeId: stats.storeId,
          storeName: stats.storeName,
          orders: stats.orders,
          dailySales: stats.dailySales,
        },
        'Store sales retrieved'
      );
    },

    /** Store manager: own-store payment transaction summary. */
    getManagerPayments: async (req: Request, res: Response): Promise<Response> => {
      const summary = await fetchPaymentSummary(sessionProfileId(req), {
        role: 'store_manager',
      });
      return sendSuccess(res, summary, 'Store payment summary retrieved');
    },

    /** Customer: own order overview plus paginated recent orders. */
    getCustomerOverview: async (req: Request, res: Response): Promise<Response> => {
      const { page, limit } = customerDashboardOrdersQuerySchema.parse(req.query);
      const allOrders = await fetchCustomerOrders(sessionProfileId(req));
      const overview = summarizeCustomerOrders(allOrders);
      const recent = paginateOrders(allOrders, page, limit);
      return sendSuccess(
        res,
        {
          overview,
          recentOrders: recent.orders,
          pagination: {
            total: recent.total,
            page: recent.page,
            limit: recent.limit,
            totalPages: recent.totalPages,
          },
        },
        'Customer dashboard overview retrieved'
      );
    },

    /** Customer: paginated list of the authenticated customer's own orders. */
    getCustomerOrders: async (req: Request, res: Response): Promise<Response> => {
      const { page, limit } = customerDashboardOrdersQuerySchema.parse(req.query);
      const allOrders = await fetchCustomerOrders(sessionProfileId(req));
      const paginated = paginateOrders(allOrders, page, limit);
      return sendSuccess(res, paginated, 'Customer orders retrieved');
    },
  };
}

export const dashboardController = createDashboardController();
