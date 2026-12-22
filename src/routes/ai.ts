import express, { NextFunction, Request, Response, Router } from 'express';
import rateLimit from 'express-rate-limit';
import { aiController } from '../controllers/ai.js';
import { sendError } from '../lib/response.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { requireCustomer } from '../middleware/customerOnly.js';
import { validate } from '../middleware/validate.js';
import {
  geminiChatRequestSchema,
  geminiMealPlanRequestSchema,
  geminiRecommendationRouteSchema,
  geminiShoppingListRequestSchema,
  geminiUnitGuidanceRequestSchema,
} from '../validators/schemas.js';

const router = Router();

const aiRequestLimiter = rateLimit({
  windowMs: 60_000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    error: 'Too many AI requests. Please try again shortly.',
  },
});

router.use(aiRequestLimiter, ...requireCustomer, express.json({ limit: '32kb' }));

router.post('/chat', validate({ body: geminiChatRequestSchema }), asyncHandler(aiController.chat));
router.post(
  '/recommendations',
  validate({ body: geminiRecommendationRouteSchema }),
  asyncHandler(aiController.recommendations)
);
router.post(
  '/shopping-list',
  validate({ body: geminiShoppingListRequestSchema }),
  asyncHandler(aiController.shoppingList)
);
router.post(
  '/meal-plan',
  validate({ body: geminiMealPlanRequestSchema }),
  asyncHandler(aiController.mealPlan)
);
router.post(
  '/unit-guidance',
  validate({ body: geminiUnitGuidanceRequestSchema }),
  asyncHandler(aiController.unitGuidance)
);

router.use((error: unknown, _req: Request, res: Response, next: NextFunction): void => {
  if (error !== null && typeof error === 'object' && 'type' in error) {
    if (error.type === 'entity.too.large') {
      sendError(res, 'AI request body is too large', 413);
      return;
    }
    if (error.type === 'entity.parse.failed') {
      sendError(res, 'AI request body is invalid JSON', 400);
      return;
    }
  }
  next(error);
});

export default router;
