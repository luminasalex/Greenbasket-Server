import { ObjectId } from 'mongodb';
import { Category } from '../../types/database.js';
import { categories } from '../collections.js';
import { BaseRepository } from './baseRepository.js';

export class CategoryRepository extends BaseRepository<Category> {
  constructor() {
    super(categories());
  }

  async findByStoreAndSlug(
    storeId: ObjectId,
    slug: string
  ): Promise<Category | null> {
    return this.findOne({ storeId, slug });
  }

  async findByStore(storeId: ObjectId): Promise<Category[]> {
    return this.find({ storeId });
  }

  async findByParent(parentId: ObjectId | null): Promise<Category[]> {
    return this.find({ parentId });
  }

  async findRootCategories(storeId: ObjectId): Promise<Category[]> {
    return this.find({ storeId, parentId: null });
  }
}
