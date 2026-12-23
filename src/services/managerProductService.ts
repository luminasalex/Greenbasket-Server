import { Filter, ObjectId, UpdateFilter } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { categories, products, profiles, stores } from '../db/collections.js';
import { Category, Product, Profile, Store } from '../types/database.js';
import {
  ManagerProductCreateInput,
  ManagerProductListQuery,
  ManagerProductUpdateInput,
  managerProductCreateSchema,
  managerProductListQuerySchema,
  managerProductUpdateSchema,
  productSchema,
} from '../validators/schemas.js';
import { ServiceError } from './serviceError.js';
import { toObjectId } from './serviceValidation.js';
import {
  MANAGER_CATEGORY_CATALOG,
  ManagerCategoryTemplate,
} from './managerCategoryCatalog.js';

export interface ManagerProductDataStore {
  findManagerById(id: ObjectId): Promise<Profile | null>;
  findOwnedActiveStore(storeId: ObjectId, ownerId: ObjectId): Promise<Store | null>;
  findCategoryById(id: ObjectId): Promise<Category | null>;
  listCategories(storeId: ObjectId): Promise<Category[]>;
  ensureCategory(
    storeId: ObjectId,
    template: ManagerCategoryTemplate,
    now: Date
  ): Promise<Category>;
  listProducts(filter: Filter<Product>, skip: number, limit: number): Promise<Product[]>;
  countProducts(filter: Filter<Product>): Promise<number>;
  createProduct(product: Omit<Product, '_id'>): Promise<Product>;
  findProductById(id: ObjectId, storeId: ObjectId): Promise<Product | null>;
  updateProduct(
    id: ObjectId,
    storeId: ObjectId,
    updates: Partial<Product>,
    now: Date
  ): Promise<Product | null>;
  deactivateProduct(id: ObjectId, storeId: ObjectId, now: Date): Promise<Product | null>;
  adjustStock(
    id: ObjectId,
    storeId: ObjectId,
    adjustment: number,
    now: Date
  ): Promise<Product | null>;
}

function createDefaultStore(): ManagerProductDataStore {
  return {
    findManagerById: (id) => profiles().findOne({ _id: id }),
    findOwnedActiveStore: (storeId, ownerId) =>
      stores().findOne({ _id: storeId, ownerId, isActive: true }),
    findCategoryById: (id) => categories().findOne({ _id: id }),
    listCategories: (storeId) =>
      categories().find({ storeId, isActive: true }).sort({ name: 1 }).toArray(),
    async ensureCategory(storeId, template, now) {
      const filter = { storeId, slug: template.slug };
      try {
        await categories().updateOne(
          filter,
          {
            $set: { isActive: true, updatedAt: now },
            $setOnInsert: {
              name: template.name,
              slug: template.slug,
              parentId: null,
              storeId,
              createdAt: now,
            },
          },
          { upsert: true }
        );
      } catch (error) {
        if (
          error === null ||
          typeof error !== 'object' ||
          !('code' in error) ||
          error.code !== 11000
        ) {
          throw error;
        }
      }

      const category = await categories().findOne(filter);
      if (!category) {
        throw new ServiceError('Category could not be added to this store', 500);
      }
      return category;
    },
    listProducts: (filter, skip, limit) =>
      products().find(filter).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).toArray(),
    countProducts: (filter) => products().countDocuments(filter),
    async createProduct(product) {
      const result = await products().insertOne(product);
      return { ...product, _id: result.insertedId };
    },
    findProductById: (id, storeId) => products().findOne({ _id: id, storeId }),
    async updateProduct(id, storeId, updates, now) {
      const update: UpdateFilter<Product> = {
        $set: { ...updates, updatedAt: now },
      };
      return products().findOneAndUpdate({ _id: id, storeId }, update, {
        returnDocument: 'after',
      });
    },
    async deactivateProduct(id, storeId, now) {
      return products().findOneAndUpdate(
        { _id: id, storeId },
        { $set: { isActive: false, updatedAt: now } },
        { returnDocument: 'after' }
      );
    },
    async adjustStock(id, storeId, adjustment, now) {
      const filter: Filter<Product> = {
        _id: id,
        storeId,
        stock:
          adjustment > 0
            ? {
                $gte: 0,
                $lte: Number.MAX_SAFE_INTEGER - adjustment,
              }
            : { $gte: -adjustment, $lte: Number.MAX_SAFE_INTEGER },
      };
      return products().findOneAndUpdate(
        filter,
        { $inc: { stock: adjustment }, $set: { updatedAt: now } },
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

function buildProductFilter(storeId: ObjectId, query: ManagerProductListQuery): Filter<Product> {
  const filter: Filter<Product> = { storeId };
  if (query.search) filter.$text = { $search: query.search };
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
  if (query.unit) filter.unit = query.unit;
  if (query.categoryId) filter.categoryId = toObjectId(query.categoryId, 'Category ID');
  if (query.isActive !== undefined) filter.isActive = query.isActive;
  if (query.isFeatured !== undefined) filter.isFeatured = query.isFeatured;
  return filter;
}

export function createManagerProductService(
  dependencies: { store?: ManagerProductDataStore; now?: () => Date } = {}
) {
  const store = dependencies.store ?? createDefaultStore();
  const now = dependencies.now ?? (() => new Date());

  async function requireOwnedStore(managerProfileId: ObjectId | string): Promise<Store> {
    const managerId = toObjectId(managerProfileId, 'Store manager profile ID');
    const manager = await store.findManagerById(managerId);
    if (
      !manager?._id?.equals(managerId) ||
      manager.role !== 'store_manager' ||
      !manager.isActive ||
      !manager.isApproved
    ) {
      throw new ServiceError('Approved active store manager profile required', 403);
    }
    if (!manager.storeId) {
      throw new ServiceError('No store is assigned to this manager', 403);
    }

    const ownedStore = await store.findOwnedActiveStore(manager.storeId, managerId);
    if (!ownedStore?._id) {
      throw new ServiceError('No active store is owned by this manager', 403);
    }
    return ownedStore;
  }

  async function requireOwnedCategory(
    categoryId: string | undefined,
    storeId: ObjectId
  ): Promise<ObjectId | undefined> {
    if (categoryId === undefined) return undefined;
    const id = toObjectId(categoryId, 'Category ID');
    const category = await store.findCategoryById(id);
    if (!category || !category.storeId.equals(storeId)) {
      throw new ServiceError('Category not found in your store', 404);
    }
    return id;
  }

  return {
    async listCategories(managerProfileId: ObjectId | string): Promise<Category[]> {
      const ownedStore = await requireOwnedStore(managerProfileId);
      return store.listCategories(ownedStore._id!);
    },

    async listCategoryCatalog(managerProfileId: ObjectId | string) {
      await requireOwnedStore(managerProfileId);
      return MANAGER_CATEGORY_CATALOG;
    },

    async addCategoryFromCatalog(
      managerProfileId: ObjectId | string,
      slug: string
    ): Promise<Category> {
      const template = MANAGER_CATEGORY_CATALOG.find((item) => item.slug === slug);
      if (!template) {
        throw new ServiceError('Category is not available in the common catalog', 400);
      }
      const ownedStore = await requireOwnedStore(managerProfileId);
      return store.ensureCategory(ownedStore._id!, template, now());
    },

    async listProducts(
      managerProfileId: ObjectId | string,
      input: ManagerProductListQuery
    ): Promise<{ products: Product[]; total: number; page: number; totalPages: number }> {
      const query = managerProductListQuerySchema.parse(input);
      const ownedStore = await requireOwnedStore(managerProfileId);
      const categoryId = await requireOwnedCategory(query.categoryId, ownedStore._id!);
      const filter = buildProductFilter(ownedStore._id!, {
        ...query,
        ...(categoryId ? { categoryId: categoryId.toHexString() } : {}),
      });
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

    async createProduct(
      managerProfileId: ObjectId | string,
      input: ManagerProductCreateInput
    ): Promise<Product> {
      const productInput = managerProductCreateSchema.parse(input);
      const ownedStore = await requireOwnedStore(managerProfileId);
      const { categoryId: requestedCategoryId, ...fields } = productInput;
      const categoryId = await requireOwnedCategory(requestedCategoryId, ownedStore._id!);
      const timestamp = now();
      const product: Omit<Product, '_id'> = {
        ...fields,
        ...(categoryId ? { categoryId } : {}),
        storeId: ownedStore._id!,
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      try {
        return await store.createProduct(product);
      } catch (error) {
        if (!isDuplicateKeyError(error)) throw error;
        const uniqueSlug = `${product.slug}-${ownedStore._id!.toHexString().slice(-6)}-${randomUUID()
          .replace(/-/g, '')
          .slice(0, 8)}`;
        return store.createProduct({ ...product, slug: uniqueSlug });
      }
    },

    async updateProduct(
      managerProfileId: ObjectId | string,
      productId: ObjectId | string,
      input: ManagerProductUpdateInput
    ): Promise<Product> {
      const updates = managerProductUpdateSchema.parse(input);
      const ownedStore = await requireOwnedStore(managerProfileId);
      const id = toObjectId(productId, 'Product ID');
      const current = await store.findProductById(id, ownedStore._id!);
      if (!current) throw new ServiceError('Product not found', 404);

      const { categoryId: requestedCategoryId, ...otherUpdates } = updates;
      const categoryId = await requireOwnedCategory(
        requestedCategoryId ?? current.categoryId?.toHexString(),
        ownedStore._id!
      );
      productSchema.parse({
        name: updates.name ?? current.name,
        slug: updates.slug ?? current.slug,
        ...(updates.description !== undefined
          ? { description: updates.description }
          : current.description !== undefined
            ? { description: current.description }
            : {}),
        price: updates.price ?? current.price,
        ...(updates.comparePrice !== undefined
          ? { comparePrice: updates.comparePrice }
          : current.comparePrice !== undefined
            ? { comparePrice: current.comparePrice }
            : {}),
        ...(updates.discountPrice !== undefined
          ? { discountPrice: updates.discountPrice }
          : current.discountPrice !== undefined
            ? { discountPrice: current.discountPrice }
            : {}),
        stock: current.stock,
        ...(updates.sku !== undefined
          ? { sku: updates.sku }
          : current.sku !== undefined
            ? { sku: current.sku }
            : {}),
        unit: updates.unit ?? current.unit,
        ...(categoryId ? { categoryId: categoryId.toHexString() } : {}),
        storeId: ownedStore._id!.toHexString(),
        images: updates.images ?? current.images,
        isActive: updates.isActive ?? current.isActive,
        isFeatured: updates.isFeatured ?? current.isFeatured,
        ...(updates.weight !== undefined
          ? { weight: updates.weight }
          : current.weight !== undefined
            ? { weight: current.weight }
            : {}),
      });
      const normalizedUpdates: Partial<Product> = {
        ...otherUpdates,
        ...(categoryId ? { categoryId } : {}),
      };
      const updated = await store.updateProduct(id, ownedStore._id!, normalizedUpdates, now());
      if (!updated) throw new ServiceError('Product not found', 404);
      return updated;
    },

    async deleteProduct(
      managerProfileId: ObjectId | string,
      productId: ObjectId | string
    ): Promise<Product> {
      const ownedStore = await requireOwnedStore(managerProfileId);
      const id = toObjectId(productId, 'Product ID');
      const deleted = await store.deactivateProduct(id, ownedStore._id!, now());
      if (!deleted) throw new ServiceError('Product not found', 404);
      return deleted;
    },

    async adjustStock(
      managerProfileId: ObjectId | string,
      productId: ObjectId | string,
      adjustment: number
    ): Promise<Product> {
      if (!Number.isSafeInteger(adjustment) || adjustment === 0) {
        throw new ServiceError('Stock adjustment must be a non-zero safe integer', 400);
      }
      const ownedStore = await requireOwnedStore(managerProfileId);
      const id = toObjectId(productId, 'Product ID');
      const updated = await store.adjustStock(id, ownedStore._id!, adjustment, now());
      if (updated) return updated;

      const product = await store.findProductById(id, ownedStore._id!);
      if (!product) throw new ServiceError('Product not found', 404);
      throw new ServiceError('Stock adjustment would produce an invalid inventory value', 409);
    },
  };
}

export const managerProductService = createManagerProductService();
