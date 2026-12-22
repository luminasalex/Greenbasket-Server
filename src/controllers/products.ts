import { Request, Response } from 'express';
import { sendSuccess, sendError } from '../lib/response.js';
import { searchProducts, getProductBySlug } from '../services/productService.js';
import { productSearchQuerySchema } from '../validators/schemas.js';

export function createProductsController(
  services: {
    searchProducts?: typeof searchProducts;
    getProductBySlug?: typeof getProductBySlug;
  } = {}
) {
  const {
    searchProducts: search = searchProducts,
    getProductBySlug: getBySlug = getProductBySlug,
  } = services;

  return {
    /**
     * Public product search with filtering and pagination.
     * All filters are allow-listed; pagination is bounded by the service.
     * Query values arrive as strings from the client; the Zod schema coerces
     * them before they reach the service.
     */
    list: async (req: Request, res: Response): Promise<Response> => {
      const filters = productSearchQuerySchema.parse(req.query);
      const result = await search(filters);
      return sendSuccess(res, result, 'Products retrieved');
    },

    /**
     * Public product detail by slug. Slugs are unique; IDs are never exposed
     * in public product URLs.
     */
    getBySlug: async (req: Request, res: Response): Promise<Response> => {
      const { slug } = req.params;
      if (typeof slug !== 'string' || !slug.trim()) {
        return sendError(res, 'Product slug is required', 400);
      }
      const product = await getBySlug(slug);
      if (!product) {
        return sendError(res, 'Product not found', 404);
      }
      return sendSuccess(res, product, 'Product retrieved');
    },
  };
}

export const productsController = createProductsController();
