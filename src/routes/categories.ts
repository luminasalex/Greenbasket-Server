import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { categoriesController } from '../controllers/categories.js';
import { categorySchema } from '../validators/schemas.js';

const router = Router();

router.get('/', asyncHandler(categoriesController.list));
router.get('/fixed', asyncHandler(categoriesController.list));
router.get('/:id', asyncHandler(categoriesController.getById));
router.post('/', validate({ body: categorySchema }), asyncHandler(categoriesController.create));
router.put('/:id', validate({ body: categorySchema }), asyncHandler(categoriesController.update));
router.delete('/:id', asyncHandler(categoriesController.delete));

export default router;
