import { Filter, ObjectId, UpdateFilter } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { categories, products, profiles, stores } from '../db/collections.js';
import { Category, Product, Profile, Store } from '../types/database.js';
import {
  AdminProductListQuery,
  ProductInput,
  adminProductListQuerySchema,
  adminProductUpdateSchema,
  productSchema,
} from '../validators/schemas.js';
import { ServiceError } from './serviceError.js';
import { toObjectId } from './serviceValidation.js';
import { validateFixedCategoryPair } from '../config/fixedCategories.js';

export interface AdminProductDataStore {
  findProfile(id: ObjectId): Promise<Profile | null>;
  findProduct(id: ObjectId): Promise<Product | null>;
  findStore(id: ObjectId): Promise<Store | null>;
  findCategory(id: ObjectId): Promise<Category | null>;
  listProducts(filter: Filter<Product>, skip: number, limit: number): Promise<Product[]>;
  countProducts(filter: Filter<Product>): Promise<number>;
  createProduct(product: Omit<Product, '_id'>): Promise<Product>;
  updateProduct(id: ObjectId, updates: Partial<Product>): Promise<Product | null>;
  deactivateProduct(id: ObjectId, updatedAt: Date): Promise<Product | null>;
}

function createDefaultStore(): AdminProductDataStore {
  return {
    findProfile: (id) => profiles().findOne({ _id: id }),
    findProduct: (id) => products().findOne({ _id: id }),
    findStore: (id) => stores().findOne({ _id: id }),
    findCategory: (id) => categories().findOne({ _id: id }),
    listProducts: (filter, skip, limit) =>
      products().find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).toArray(),
    countProducts: (filter) => products().countDocuments(filter),
    async createProduct(product) {
      const result = await products().insertOne(product);
      return { ...product, _id: result.insertedId };
    },
    async updateProduct(id, updates) {
      const update: UpdateFilter<Product> = { $set: updates };
      return products().findOneAndUpdate({ _id: id }, update, { returnDocument: 'after' });
    },
    async deactivateProduct(id, updatedAt) {
      return products().findOneAndUpdate(
        { _id: id },
        { $set: { isActive: false, updatedAt } },
        { returnDocument: 'after' }
      );
    },
  };
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 11000
  );
}

function buildFilter(query: AdminProductListQuery): Filter<Product> {
  const filter: Filter<Product> = {};
  if (query.search) filter.$text = { $search: query.search };
  if (query.storeId) filter.storeId = toObjectId(query.storeId, 'Store ID');
  if (query.categoryId) filter.categoryId = toObjectId(query.categoryId, 'Category ID');
  if (query.isActive !== undefined) filter.isActive = query.isActive;
  if (query.isFeatured !== undefined) filter.isFeatured = query.isFeatured;
  if (query.unit) filter.unit = query.unit;
  if (query.minPrice !== undefined || query.maxPrice !== undefined) {
    filter.price = {
      ...(query.minPrice !== undefined ? { $gte: query.minPrice } : {}),
      ...(query.maxPrice !== undefined ? { $lte: query.maxPrice } : {}),
    };
  }
  if (query.minStock !== undefined || query.maxStock !== undefined) {
    filter.stock = {
      ...(query.minStock !== undefined ? { $gte: query.minStock } : {}),
      ...(query.maxStock !== undefined ? { $lte: query.maxStock } : {}),
    };
  }
  return filter;
}

function toStoredProduct(input: ProductInput, now: Date): Omit<Product, '_id'> {
  const { storeId, categoryId, ...fields } = input;
  return {
    ...fields,
    storeId: toObjectId(storeId, 'Store ID'),
    ...(categoryId ? { categoryId: toObjectId(categoryId, 'Category ID') } : {}),
    createdAt: now,
    updatedAt: now,
  };
}

export function createAdminProductService(dependencies: {
  store?: AdminProductDataStore;
  now?: () => Date;
} = {}) {
  const store = dependencies.store ?? createDefaultStore();
  const now = dependencies.now ?? (() => new Date());

  async function requireAdmin(adminIdInput: ObjectId | string): Promise<ObjectId> {
    const adminId = toObjectId(adminIdInput, 'Admin profile ID');
    const profile = await store.findProfile(adminId);
    if (!profile || profile.role !== 'admin' || !profile.isActive) {
      throw new ServiceError('Active admin profile required', 403);
    }
    return adminId;
  }

  async function validateProductReferences(
    storeId: string,
    categoryId?: string
  ): Promise<void> {
    const storeIdObject = toObjectId(storeId, 'Store ID');
    const ownedStore = await store.findStore(storeIdObject);
    if (!ownedStore || !ownedStore.isActive) {
      throw new ServiceError('An active store is required for this product', 400);
    }
    if (categoryId) {
      const category = await store.findCategory(toObjectId(categoryId, 'Category ID'));
      if (!category || !category.isActive || !category.storeId.equals(storeIdObject)) {
        throw new ServiceError('Choose an active category from the selected store', 400);
      }
    }
  }

  return {
    async listProducts(
      adminId: ObjectId | string,
      input: AdminProductListQuery
    ): Promise<{ products: Product[]; total: number; page: number; totalPages: number }> {
      await requireAdmin(adminId);
      const query = adminProductListQuerySchema.parse(input);
      const filter = buildFilter(query);
      const skip = (query.page - 1) * query.limit;
      const [productList, total] = await Promise.all([
        store.listProducts(filter, skip, query.limit),
        store.countProducts(filter),
      ]);
      return {
        products: productList,
        total,
        page: query.page,
        totalPages: Math.ceil(total / query.limit),
      };
    },

    async createProduct(adminId: ObjectId | string, input: unknown): Promise<Product> {
      await requireAdmin(adminId);
      const parsed = productSchema.parse(input);
      if (!parsed.fixedCategorySlug || !parsed.fixedSubcategorySlug) {
        throw new ServiceError('Fixed category and subcategory are required', 400);
      }
      const fixedCategory = validateFixedCategoryPair(
        parsed.fixedCategorySlug,
        parsed.fixedSubcategorySlug
      );
      if (!fixedCategory.valid) {
        throw new ServiceError(fixedCategory.message, 400);
      }
      await validateProductReferences(parsed.storeId, parsed.categoryId);
      const storedProduct = toStoredProduct(parsed, now());
      try {
        return await store.createProduct(storedProduct);
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        const uniqueSlug = `${storedProduct.slug}-${storedProduct.storeId
          .toHexString()
          .slice(-6)}-${randomUUID().replace(/-/g, '').slice(0, 8)}`;
        try {
          return await store.createProduct({ ...storedProduct, slug: uniqueSlug });
        } catch (retryError) {
          if (isDuplicateKeyError(retryError)) {
            throw new ServiceError('A product with this slug already exists', 409);
          }
          throw retryError;
        }
      }
    },

    async updateProduct(
      adminId: ObjectId | string,
      productId: ObjectId | string,
      input: unknown
    ): Promise<Product> {
      await requireAdmin(adminId);
      const id = toObjectId(productId, 'Product ID');
      const current = await store.findProduct(id);
      if (!current) throw new ServiceError('Product not found', 404);
      const updates = adminProductUpdateSchema.parse(input);
      const merged = productSchema.parse({
        ...current,
        ...updates,
        storeId: updates.storeId ?? current.storeId.toHexString(),
        ...(updates.categoryId !== undefined
          ? { categoryId: updates.categoryId }
          : current.categoryId
            ? { categoryId: current.categoryId.toHexString() }
            : {}),
      });
      await validateProductReferences(merged.storeId, merged.categoryId);
      const { storeId, categoryId, ...fields } = merged;
      try {
        const updated = await store.updateProduct(id, {
          ...fields,
          storeId: toObjectId(storeId, 'Store ID'),
          ...(categoryId ? { categoryId: toObjectId(categoryId, 'Category ID') } : {}),
          updatedAt: now(),
        });
        if (!updated) throw new ServiceError('Product changed during update', 409);
        return updated;
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw new ServiceError('A product with this slug already exists', 409);
        }
        throw error;
      }
    },

    async deactivateProduct(
      adminId: ObjectId | string,
      productId: ObjectId | string
    ): Promise<Product> {
      await requireAdmin(adminId);
      const id = toObjectId(productId, 'Product ID');
      const product = await store.deactivateProduct(id, now());
      if (!product) throw new ServiceError('Product not found', 404);
      return product;
    },
  };
}

export const adminProductService = createAdminProductService();
