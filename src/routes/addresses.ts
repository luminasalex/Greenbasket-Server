import { Router } from 'express';
import { validate } from '../middleware/validate.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { addressesController } from '../controllers/addresses.js';
import { addressSchema } from '../validators/schemas.js';

const router = Router();

router.get('/', asyncHandler(addressesController.list));
router.get('/:id', asyncHandler(addressesController.getById));
router.post('/', validate({ body: addressSchema }), asyncHandler(addressesController.create));
router.put('/:id', validate({ body: addressSchema }), asyncHandler(addressesController.update));
router.delete('/:id', asyncHandler(addressesController.delete));

export default router;
