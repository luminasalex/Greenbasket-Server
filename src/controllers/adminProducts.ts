import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess } from '../lib/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import {
  adminProductService,
  createAdminProductService,
} from '../services/adminProductService.js';
import { ServiceError } from '../services/serviceError.js';
import {
  adminProductIdParamsSchema,
  adminProductListQuerySchema,
  adminProductUpdateSchema,
  productSchema,
} from '../validators/schemas.js';

type AdminProductService = ReturnType<typeof createAdminProductService>;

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

export function createAdminProductsController(
  services: Partial<AdminProductService> = {}
) {
  const {
    listProducts = adminProductService.listProducts,
    createProduct = adminProductService.createProduct,
    updateProduct = adminProductService.updateProduct,
    deactivateProduct = adminProductService.deactivateProduct,
  } = services;

  return {
    list: async (req: Request, res: Response): Promise<Response> =>
      sendSuccess(
        res,
        await listProducts(
          sessionAdminId(req),
          adminProductListQuerySchema.parse(req.query)
        ),
        'Products retrieved'
      ),

    create: async (req: Request, res: Response): Promise<Response> => {
      const product = await createProduct(
        sessionAdminId(req),
        productSchema.parse(req.body)
      );
      return sendSuccess(res, product, 'Product created', 201);
    },

    update: async (req: Request, res: Response): Promise<Response> => {
      const { id } = adminProductIdParamsSchema.parse(req.params);
      const product = await updateProduct(
        sessionAdminId(req),
        id,
        adminProductUpdateSchema.parse(req.body)
      );
      return sendSuccess(res, product, 'Product updated');
    },

    remove: async (req: Request, res: Response): Promise<Response> => {
      const { id } = adminProductIdParamsSchema.parse(req.params);
      const product = await deactivateProduct(sessionAdminId(req), id);
      return sendSuccess(res, product, 'Product deactivated');
    },
  };
}

export const adminProductsController = createAdminProductsController();
