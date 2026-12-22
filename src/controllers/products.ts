import { Request, Response } from 'express';
import { sendSuccess, sendError } from '../lib/response.js';
import { searchProducts, getProductBySlug } from '../services/productService.js';
import { productSearchQuerySchema } from '../validators/schemas.js';

export const productsController = {
  /**
   * Public product search with filtering and pagination.
   * All filters are allow-listed; pagination is bounded by the service.
   * Query values arrive as strings from the client; the Zod schema coerces
   * them before they reach the service.
   */
  list: async (req: Request, res: Response): Promise<Response> => {
    const filters = productSearchQuerySchema.parse(req.query);
    const result = await searchProducts(filters);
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
    const product = await getProductBySlug(slug);
    if (!product) {
      return sendError(res, 'Product not found', 404);
    }
    return sendSuccess(res, product, 'Product retrieved');
  },
};
