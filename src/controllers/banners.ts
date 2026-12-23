import { Request, Response } from 'express';
import { sendSuccess } from '../lib/response.js';
import { bannerService, createBannerService } from '../services/bannerService.js';
import { adminRecordIdParamsSchema, bannerBodySchema } from '../validators/schemas.js';

type BannerService = ReturnType<typeof createBannerService>;

export function createBannerController(service: BannerService = bannerService) {
  return {
    listActive: async (_req: Request, res: Response): Promise<Response> => {
      return sendSuccess(res, await service.listActive(), 'Active banners retrieved');
    },

    listAll: async (_req: Request, res: Response): Promise<Response> => {
      return sendSuccess(res, await service.listAll(), 'Banners retrieved');
    },

    create: async (req: Request, res: Response): Promise<Response> => {
      const input = bannerBodySchema.parse(req.body);
      return sendSuccess(res, await service.create(input), 'Banner created', 201);
    },

    update: async (req: Request, res: Response): Promise<Response> => {
      const { id } = adminRecordIdParamsSchema.parse(req.params);
      const input = bannerBodySchema.parse(req.body);
      return sendSuccess(res, await service.update(id, input), 'Banner updated');
    },

    remove: async (req: Request, res: Response): Promise<Response> => {
      const { id } = adminRecordIdParamsSchema.parse(req.params);
      await service.remove(id);
      return sendSuccess(res, { id }, 'Banner deleted');
    },
  };
}

export const bannerController = createBannerController();
