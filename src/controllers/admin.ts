import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess } from '../lib/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import { adminService, createAdminService } from '../services/adminService.js';
import { ServiceError } from '../services/serviceError.js';
import {
  adminManagerApprovalBodySchema,
  adminPaymentListQuerySchema,
  adminRecordIdParamsSchema,
  adminUserActiveBodySchema,
  adminUserListQuerySchema,
} from '../validators/schemas.js';

type AdminService = ReturnType<typeof createAdminService>;

function sessionAdminId(req: Request): ObjectId {
  const profile = (req as AuthenticatedRequest).profile;
  if (!profile?._id) {
    throw new ServiceError('Authenticated admin profile is missing', 401);
  }
  if (profile.role !== 'admin' || !profile.isActive) {
    throw new ServiceError('Active admin profile required', 403);
  }
  return profile._id;
}

export function createAdminController(services: Partial<AdminService> = {}) {
  const {
    listUsers = adminService.listUsers,
    listPayments = adminService.listPayments,
    getPayment = adminService.getPayment,
    setManagerApproval = adminService.setManagerApproval,
    setUserActive = adminService.setUserActive,
  } = services;

  return {
    listUsers: async (req: Request, res: Response): Promise<Response> => {
      const result = await listUsers(
        sessionAdminId(req),
        adminUserListQuerySchema.parse(req.query)
      );
      return sendSuccess(res, result, 'Users retrieved');
    },

    listPayments: async (req: Request, res: Response): Promise<Response> => {
      const result = await listPayments(
        sessionAdminId(req),
        adminPaymentListQuerySchema.parse(req.query)
      );
      return sendSuccess(res, result, 'Payments retrieved');
    },

    getPayment: async (req: Request, res: Response): Promise<Response> => {
      const { id } = adminRecordIdParamsSchema.parse(req.params);
      const result = await getPayment(sessionAdminId(req), id);
      return sendSuccess(res, result, 'Payment retrieved');
    },

    setManagerApproval: async (req: Request, res: Response): Promise<Response> => {
      const { id } = adminRecordIdParamsSchema.parse(req.params);
      const { isApproved } = adminManagerApprovalBodySchema.parse(req.body);
      const result = await setManagerApproval(sessionAdminId(req), id, isApproved);
      return sendSuccess(res, result, 'Store manager approval updated');
    },

    setUserActive: async (req: Request, res: Response): Promise<Response> => {
      const { id } = adminRecordIdParamsSchema.parse(req.params);
      const { isActive } = adminUserActiveBodySchema.parse(req.body);
      const result = await setUserActive(sessionAdminId(req), id, isActive);
      return sendSuccess(res, result, 'User status updated');
    },
  };
}

export const adminController = createAdminController();
