import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { storesController } from '../controllers/stores.js';
import { storeSchema } from '../validators/schemas.js';

const router = Router();

router.get('/', asyncHandler(storesController.list));
router.get('/:id', asyncHandler(storesController.getById));
router.post('/', validate({ body: storeSchema }), asyncHandler(storesController.create));
router.put('/:id', validate({ body: storeSchema }), asyncHandler(storesController.update));
router.delete('/:id', asyncHandler(storesController.delete));

export default router;
