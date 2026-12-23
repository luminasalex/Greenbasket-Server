import { Request, Response } from 'express';
import { stores } from '../db/collections.js';
import { sendSuccess } from '../lib/response.js';
import { geminiService } from '../services/gemini.service.js';
import { searchProducts } from '../services/productService.js';
import { ServiceError } from '../services/serviceError.js';
import { Product } from '../types/database.js';
import {
  GeminiFallbackReason,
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

function getFallbackReason(error: unknown): GeminiFallbackReason {
  if (!(error instanceof ServiceError)) return 'service_unavailable';
  if (error.statusCode === 404) return 'no_information';
  if (error.statusCode === 504) return 'timeout';
  if (
    error.statusCode === 422 ||
    error.statusCode === 400 ||
    (error.statusCode === 502 && /invalid response/i.test(error.message))
  ) {
    return 'incomplete_response';
  }
  if (error.statusCode === 429) return 'rate_limit';
  if (error.statusCode === 502) return 'service_unavailable';
  if (error.statusCode === 503 && /rate limit|too many requests/i.test(error.message)) {
    return 'rate_limit';
  }
  if (error.statusCode >= 500) return 'service_unavailable';
  return 'unknown_information';
}

function createFallbackResponse(
  reason: GeminiFallbackReason,
  languageContext: string
): GeminiServiceResponse {
  const isBengali = /[\u0980-\u09FF]/.test(languageContext);
  const messages: Record<GeminiFallbackReason, { en: string; bn: string }> = {
    rate_limit: {
      en: "I'm receiving too many requests right now. Please try again in a moment.",
      bn: 'এই মুহূর্তে অনেক অনুরোধ আসছে। অনুগ্রহ করে একটু পরে আবার চেষ্টা করুন।',
    },
    service_unavailable: {
      en: "I'm having a little trouble processing your request right now. Please try again in a moment. I'm still here to help!",
      bn: 'আপনার অনুরোধটি প্রক্রিয়া করতে আমার একটু সমস্যা হচ্ছে। অনুগ্রহ করে কিছুক্ষণ পরে আবার চেষ্টা করুন—আমি সাহায্য করতে এখানেই আছি!',
    },
    timeout: {
      en: "I'm taking longer than expected to respond. Please try asking again in a moment.",
      bn: 'উত্তর দিতে প্রত্যাশার চেয়ে বেশি সময় লাগছে। অনুগ্রহ করে একটু পরে আবার জিজ্ঞাসা করুন।',
    },
    no_information: {
      en: "I couldn't find enough reliable information to give you an accurate answer. Could you provide a little more context?",
      bn: 'সঠিক উত্তর দেওয়ার মতো যথেষ্ট নির্ভরযোগ্য তথ্য খুঁজে পাইনি। অনুগ্রহ করে আরও কিছু প্রেক্ষাপট দেবেন?',
    },
    incomplete_response: {
      en: "I couldn't generate a complete answer for this question. Please try asking in a slightly different way.",
      bn: 'এই প্রশ্নের জন্য সম্পূর্ণ উত্তর তৈরি করতে পারিনি। অনুগ্রহ করে একটু ভিন্নভাবে আবার জিজ্ঞাসা করুন।',
    },
    unknown_information: {
      en: "I'm not completely sure about this information, so I don't want to give you an incorrect answer.",
      bn: 'এই তথ্য সম্পর্কে আমি পুরোপুরি নিশ্চিত নই, তাই ভুল তথ্য দিতে চাই না।',
    },
  };

  return {
    text: isBengali ? messages[reason].bn : messages[reason].en,
    model: 'fallback',
    source: 'fallback',
    fallbackReason: reason,
  };
}

function getRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null
    ? (value as Record<string, unknown>)
    : {};
}

function getTextField(value: unknown, field: string): string {
  const fieldValue = getRecord(value)[field];
  return typeof fieldValue === 'string' ? fieldValue : '';
}

function isFallbackReason(value: unknown): value is GeminiFallbackReason {
  return (
    value === 'rate_limit' ||
    value === 'service_unavailable' ||
    value === 'timeout' ||
    value === 'no_information' ||
    value === 'incomplete_response' ||
    value === 'unknown_information'
  );
}

function isValidServiceResponse(value: unknown): value is GeminiServiceResponse {
  if (value === null || typeof value !== 'object') return false;
  const response = value as Partial<GeminiServiceResponse>;
  if (
    typeof response.text !== 'string' ||
    !response.text.trim() ||
    typeof response.model !== 'string' ||
    !response.model.trim() ||
    (response.source !== 'gemini' && response.source !== 'fallback')
  ) {
    return false;
  }
  return response.source === 'fallback'
    ? isFallbackReason(response.fallbackReason)
    : response.fallbackReason === null;
}

function logAiError(error: unknown): void {
  const technicalCause =
    error instanceof ServiceError ? error.technicalCause : undefined;
  const causeDetails =
    technicalCause instanceof Error
      ? `; caused by ${technicalCause.name}: ${technicalCause.message}`
      : '';
  const name = error instanceof Error ? error.name : 'UnknownError';
  const message = `${error instanceof Error ? error.message : String(error)}${causeDetails}`;
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const redactedMessage = apiKey ? message.split(apiKey).join('[REDACTED]') : message;
  const safeMessage = redactedMessage
    .replace(/AIza[0-9A-Za-z_-]{20,}/g, '[REDACTED]')
    .replace(/(api[-_ ]?key|authorization|token)(\s*[:=]\s*|\s+)[^\s,;]+/gi, '$1=[REDACTED]')
    .slice(0, 1_000);
  console.error('[ai] request failed', {
    name,
    ...(error instanceof ServiceError ? { statusCode: error.statusCode } : {}),
    message: safeMessage,
  });
}

async function respondWithFallback(
  res: Response,
  action: () => Promise<GeminiServiceResponse>,
  languageContext: string,
  logError: (error: unknown) => void
): Promise<Response> {
  try {
    const response: unknown = await action();
    if (!isValidServiceResponse(response)) {
      throw new ServiceError('AI service returned an invalid response', 502);
    }
    return sendSuccess(res, response, 'AI assistant response ready');
  } catch (error) {
    if (!(error instanceof ServiceError && error.statusCode === 404)) {
      logError(error);
    }
    return sendSuccess(
      res,
      createFallbackResponse(getFallbackReason(error), languageContext),
      'AI assistant response ready'
    );
  }
}

export function createAiController(
  dependencies: {
    service?: GeminiAiService;
    searchCatalog?: (query: string) => Promise<Product[]>;
    logError?: (error: unknown) => void;
  } = {}
) {
  const service = dependencies.service ?? geminiService;
  const searchCatalog = dependencies.searchCatalog ?? findActiveCatalogProducts;
  const logError = dependencies.logError ?? logAiError;

  return {
    chat: async (req: Request, res: Response): Promise<Response> => {
      const body = getRecord(req.body);
      const messages = Array.isArray(body.messages) ? body.messages : [];
      const latestMessage = getTextField(messages[messages.length - 1], 'text');
      return respondWithFallback(
        res,
        () => service.chat(req.body as GeminiChatRequest),
        latestMessage,
        logError
      );
    },

    recommendations: async (req: Request, res: Response): Promise<Response> => {
      const query = getTextField(req.body, 'query');
      return respondWithFallback(
        res,
        async () => {
          const catalog = await searchCatalog(query);
          const availableProducts: GeminiRecommendationRequest['products'] = catalog
            .filter((product) => product._id)
            .map((product) => ({
              id: product._id!.toHexString(),
              name: product.name.slice(0, 160),
              ...(product.description
                ? { description: product.description.slice(0, 500) }
                : {}),
              price: product.discountPrice ?? product.price,
              unit: product.unit,
              stock: product.stock,
            }));
          if (!availableProducts.length) {
            throw new ServiceError('No matching active products were found', 404);
          }
          return service.recommendProducts({ query, products: availableProducts });
        },
        query,
        logError
      );
    },

    shoppingList: async (req: Request, res: Response): Promise<Response> => {
      const request = req.body as GeminiShoppingListRequest;
      const body = getRecord(req.body);
      const items = Array.isArray(body.items) ? body.items : [];
      const itemNames = items.map((item) => getTextField(item, 'name')).join(' ');
      return respondWithFallback(
        res,
        () => service.generateShoppingList(request),
        itemNames,
        logError
      );
    },

    mealPlan: async (req: Request, res: Response): Promise<Response> => {
      const request = req.body as GeminiMealPlanRequest;
      const body = getRecord(req.body);
      const restrictions = Array.isArray(body.dietaryRestrictions)
        ? body.dietaryRestrictions.filter(
            (restriction): restriction is string => typeof restriction === 'string'
          )
        : [];
      return respondWithFallback(
        res,
        () => service.generateMealPlan(request),
        `${getTextField(body, 'preferences')} ${restrictions.join(' ')}`,
        logError
      );
    },

    unitGuidance: async (req: Request, res: Response): Promise<Response> => {
      const request = req.body as GeminiUnitGuidanceRequest;
      return respondWithFallback(
        res,
        () => service.provideUnitGuidance(request),
        `${getTextField(req.body, 'productName')} ${getTextField(req.body, 'question')}`,
        logError
      );
    },
  };
}

export const aiController = createAiController();
