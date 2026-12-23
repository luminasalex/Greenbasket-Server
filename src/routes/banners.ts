import { Router } from 'express';
import { bannerController } from '../controllers/banners.js';
import { asyncHandler } from '../middleware/asyncHandler.js';

const router = Router();

router.get('/', asyncHandler(bannerController.listActive));

export default router;
