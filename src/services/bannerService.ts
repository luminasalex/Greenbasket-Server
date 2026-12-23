import { Filter, ObjectId } from 'mongodb';
import { banners } from '../db/collections.js';
import { Banner } from '../types/database.js';
import { bannerBodySchema } from '../validators/schemas.js';
import { ServiceError } from './serviceError.js';
import { toObjectId } from './serviceValidation.js';

export type BannerInput = ReturnType<typeof bannerBodySchema.parse>;

export interface BannerRecord {
  id: string;
  imageUrl: string;
  redirectUrl: string;
  altText: string;
  sortOrder: number;
  isActive: boolean;
}

export interface BannerDataStore {
  list(filter: Filter<Banner>): Promise<Banner[]>;
  create(banner: Banner): Promise<Banner>;
  update(id: ObjectId, input: BannerInput, updatedAt: Date): Promise<Banner | null>;
  remove(id: ObjectId): Promise<boolean>;
}

function createDefaultStore(): BannerDataStore {
  return {
    list: (filter) =>
      banners()
        .find(filter)
        .sort({ sortOrder: 1, createdAt: 1, _id: 1 })
        .toArray(),
    async create(banner) {
      const result = await banners().insertOne(banner);
      return { ...banner, _id: result.insertedId };
    },
    update: (id, input, updatedAt) =>
      banners().findOneAndUpdate(
        { _id: id },
        { $set: { ...input, updatedAt } },
        { returnDocument: 'after' }
      ),
    async remove(id) {
      const result = await banners().deleteOne({ _id: id });
      return result.deletedCount > 0;
    },
  };
}

function toBannerRecord(banner: Banner): BannerRecord {
  if (!banner._id) throw new ServiceError('Banner record is missing its ID', 500);
  return {
    id: banner._id.toHexString(),
    imageUrl: banner.imageUrl,
    redirectUrl: banner.redirectUrl,
    altText: banner.altText,
    sortOrder: banner.sortOrder,
    isActive: banner.isActive,
  };
}

export function createBannerService(
  dependencies: { store?: BannerDataStore; now?: () => Date } = {}
) {
  const store = dependencies.store ?? createDefaultStore();
  const now = dependencies.now ?? (() => new Date());

  return {
    async listActive(): Promise<BannerRecord[]> {
      const results = await store.list({ isActive: true });
      return results.map(toBannerRecord);
    },

    async listAll(): Promise<BannerRecord[]> {
      const results = await store.list({});
      return results.map(toBannerRecord);
    },

    async create(input: unknown): Promise<BannerRecord> {
      const validInput = bannerBodySchema.parse(input);
      const timestamp = now();
      const banner = await store.create({
        ...validInput,
        createdAt: timestamp,
        updatedAt: timestamp,
      });
      return toBannerRecord(banner);
    },

    async update(id: string, input: unknown): Promise<BannerRecord> {
      const bannerId = toObjectId(id, 'Banner ID');
      const validInput = bannerBodySchema.parse(input);
      const banner = await store.update(bannerId, validInput, now());
      if (!banner) throw new ServiceError('Banner not found', 404);
      return toBannerRecord(banner);
    },

    async remove(id: string): Promise<void> {
      const bannerId = toObjectId(id, 'Banner ID');
      if (!(await store.remove(bannerId))) {
        throw new ServiceError('Banner not found', 404);
      }
    },
  };
}

export const bannerService = createBannerService();
