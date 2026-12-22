import { Request, Response } from 'express';
import { stores } from '../db/collections.js';
import { sendSuccess } from '../lib/response.js';
import { geminiService } from '../services/gemini.service.js';
import { searchProducts } from '../services/productService.js';
import { ServiceError } from '../services/serviceError.js';
import { Product } from '../types/database.js';
import {
  GeminiChatRequest,
  GeminiMealPlanRequest,
  GeminiRecommendationRequest,
  GeminiServiceResponse,
  GeminiShoppingListRequest,
  GeminiUnitGuidanceRequest,
} from '../services/gemini.service.js';

type GeminiAiService = Pick<
  typeof geminiService,
  'chat' | 'recommendProducts' | 'generateShoppingList' | 'generateMealPlan' | 'provideUnitGuidance'
>;

async function findActiveCatalogProducts(query: string): Promise<Product[]> {
  const result = await searchProducts({ search: query, limit: 50 });
  if (!result.products.length) return [];

  const storeIds = [
    ...new Map(
      result.products.map((product) => [product.storeId.toHexString(), product.storeId] as const)
    ).values(),
  ];
  if (!storeIds.length) return [];

  const activeStores = await stores()
    .find({ _id: { $in: storeIds }, isActive: true }, { projection: { _id: 1 } })
    .toArray();
  const activeStoreIds = new Set(activeStores.map((store) => store._id!.toHexString()));
  return result.products.filter(
    (product) => product._id && activeStoreIds.has(product.storeId.toHexString())
  );
}

export function createAiController(
  dependencies: {
    service?: GeminiAiService;
    searchCatalog?: (query: string) => Promise<Product[]>;
  } = {}
) {
  const service = dependencies.service ?? geminiService;
  const searchCatalog = dependencies.searchCatalog ?? findActiveCatalogProducts;

  return {
    chat: async (req: Request, res: Response): Promise<Response> => {
      const response: GeminiServiceResponse = await service.chat(req.body as GeminiChatRequest);
      return sendSuccess(res, response, 'AI response generated');
    },

    recommendations: async (req: Request, res: Response): Promise<Response> => {
      const { query } = req.body as { query: string };
      const catalog = await searchCatalog(query);
      const availableProducts: GeminiRecommendationRequest['products'] = catalog
        .filter((product) => product._id)
        .map((product) => ({
          id: product._id!.toHexString(),
          name: product.name.slice(0, 160),
          ...(product.description ? { description: product.description.slice(0, 500) } : {}),
          price: product.discountPrice ?? product.price,
          unit: product.unit,
          stock: product.stock,
        }));
      if (!availableProducts.length) {
        throw new ServiceError('No matching active products were found', 404);
      }

      const response = await service.recommendProducts({ query, products: availableProducts });
      return sendSuccess(res, response, 'Product recommendations generated');
    },

    shoppingList: async (req: Request, res: Response): Promise<Response> => {
      const response: GeminiServiceResponse = await service.generateShoppingList(
        req.body as GeminiShoppingListRequest
      );
      return sendSuccess(res, response, 'Shopping list generated');
    },

    mealPlan: async (req: Request, res: Response): Promise<Response> => {
      const response: GeminiServiceResponse = await service.generateMealPlan(
        req.body as GeminiMealPlanRequest
      );
      return sendSuccess(res, response, 'Meal plan generated');
    },

    unitGuidance: async (req: Request, res: Response): Promise<Response> => {
      const response: GeminiServiceResponse = await service.provideUnitGuidance(
        req.body as GeminiUnitGuidanceRequest
      );
      return sendSuccess(res, response, 'Unit guidance generated');
    },
  };
}

export const aiController = createAiController();
