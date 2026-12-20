import { ObjectId } from 'mongodb';
import { Product } from '../../types/database.js';
import { products } from '../collections.js';
import { BaseRepository } from './baseRepository.js';

export class ProductRepository extends BaseRepository<Product> {
  constructor() {
    super(products());
  }

  async findBySlug(slug: string): Promise<Product | null> {
    return this.findOne({ slug });
  }

  async findByStore(storeId: ObjectId): Promise<Product[]> {
    return this.find({ storeId });
  }

  async findByCategory(categoryId: ObjectId): Promise<Product[]> {
    return this.find({ categoryId });
  }

  async findActive(): Promise<Product[]> {
    return this.find({ isActive: true });
  }

  async findFeatured(): Promise<Product[]> {
    return this.find({ isFeatured: true, isActive: true });
  }

  async findLowStock(threshold: number): Promise<Product[]> {
    return this.find({ stock: { $lt: threshold }, isActive: true });
  }
}
