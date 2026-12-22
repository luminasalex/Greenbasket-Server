import { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { sendSuccess } from '../lib/response.js';
import { AuthenticatedRequest } from '../middleware/auth.js';
import {
  createManagerProductService,
  managerProductService,
} from '../services/managerProductService.js';
import { ServiceError } from '../services/serviceError.js';
import {
  managerProductCreateSchema,
  managerProductIdParamsSchema,
  managerProductListQuerySchema,
  managerProductUpdateSchema,
  managerCategoryCatalogAddSchema,
  managerStockAdjustmentSchema,
} from '../validators/schemas.js';

type ManagerProductService = ReturnType<typeof createManagerProductService>;

function sessionManagerId(req: Request): ObjectId {
  const profile = (req as AuthenticatedRequest).profile;
  if (!profile?._id) {
    throw new ServiceError('Authenticated store manager profile is missing', 401);
  }
  if (profile.role !== 'store_manager' || !profile.isActive || !profile.isApproved) {
    throw new ServiceError('Approved active store manager profile required', 403);
  }
  return profile._id;
}

export function createManagerProductsController(services: Partial<ManagerProductService> = {}) {
  const {
    addCategoryFromCatalog = managerProductService.addCategoryFromCatalog,
    listCategories = managerProductService.listCategories,
    listCategoryCatalog = managerProductService.listCategoryCatalog,
    listProducts = managerProductService.listProducts,
    createProduct = managerProductService.createProduct,
    updateProduct = managerProductService.updateProduct,
    deleteProduct = managerProductService.deleteProduct,
    adjustStock = managerProductService.adjustStock,
  } = services;

  return {
    listCategories: async (req: Request, res: Response): Promise<Response> => {
      const result = await listCategories(sessionManagerId(req));
      return sendSuccess(res, result, 'Store categories retrieved');
    },

    listCategoryCatalog: async (req: Request, res: Response): Promise<Response> => {
      const result = await listCategoryCatalog(sessionManagerId(req));
      return sendSuccess(res, result, 'Common category catalog retrieved');
    },

    addCategoryFromCatalog: async (req: Request, res: Response): Promise<Response> => {
      const { slug } = managerCategoryCatalogAddSchema.parse(req.body);
      const category = await addCategoryFromCatalog(sessionManagerId(req), slug);
      return sendSuccess(res, category, 'Category added to store', 201);
    },

    list: async (req: Request, res: Response): Promise<Response> => {
      const result = await listProducts(
        sessionManagerId(req),
        managerProductListQuerySchema.parse(req.query)
      );
      return sendSuccess(res, result, 'Store products retrieved');
    },

    create: async (req: Request, res: Response): Promise<Response> => {
      const input = managerProductCreateSchema.parse(req.body);
      const product = await createProduct(sessionManagerId(req), input);
      return sendSuccess(res, product, 'Product created', 201);
    },

    update: async (req: Request, res: Response): Promise<Response> => {
      const { id } = managerProductIdParamsSchema.parse(req.params);
      const input = managerProductUpdateSchema.parse(req.body);
      const product = await updateProduct(sessionManagerId(req), id, input);
      return sendSuccess(res, product, 'Product updated');
    },

    remove: async (req: Request, res: Response): Promise<Response> => {
      const { id } = managerProductIdParamsSchema.parse(req.params);
      const product = await deleteProduct(sessionManagerId(req), id);
      return sendSuccess(res, product, 'Product deactivated');
    },

    adjustStock: async (req: Request, res: Response): Promise<Response> => {
      const { id } = managerProductIdParamsSchema.parse(req.params);
      const { adjustment } = managerStockAdjustmentSchema.parse(req.body);
      const product = await adjustStock(sessionManagerId(req), id, adjustment);
      return sendSuccess(res, product, 'Product stock adjusted');
    },
  };
}

export const managerProductsController = createManagerProductsController();
