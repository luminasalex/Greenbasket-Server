import { ClientSession, Filter, ObjectId, Sort } from 'mongodb';
import { categories, products, profiles, stores } from '../db/collections.js';
import { Product, ProductUnit } from '../types/database.js';
import { ServiceError } from './serviceError.js';
import { nonNegativeInteger, positiveInteger, toObjectId } from './serviceValidation.js';

export interface ProductSearchFilters {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: 'newest' | 'price-low' | 'price-high' | 'name';
  minPrice?: number;
  maxPrice?: number;
  minStock?: number;
  maxStock?: number;
  unit?: ProductUnit;
  isFeatured?: boolean;
  storeId?: ObjectId | string;
  categoryId?: ObjectId | string;
  fixedCategorySlug?: string;
  fixedSubcategorySlug?: string;
}

export interface StockRequest {
  productId: ObjectId | string;
  quantity: number;
}

function validateRange(min: number | undefined, max: number | undefined, label: string): void {
  if (min !== undefined && (!Number.isFinite(min) || min < 0)) {
    throw new ServiceError(`${label} minimum must be a non-negative number`, 400);
  }
  if (max !== undefined && (!Number.isFinite(max) || max < 0)) {
    throw new ServiceError(`${label} maximum must be a non-negative number`, 400);
  }
  if (min !== undefined && max !== undefined && min > max) {
    throw new ServiceError(`${label} minimum cannot exceed maximum`, 400);
  }
}

function emptySearchResult(page: number) {
  return {
    products: [] as Product[],
    total: 0,
    page,
    totalPages: 0,
  };
}

/**
 * Search active products. Filters are allow-listed and pagination is bounded.
 */
export async function searchProducts(filters: ProductSearchFilters = {}): Promise<{
  products: Product[];
  total: number;
  page: number;
  totalPages: number;
}> {
  if (!filters || typeof filters !== 'object') {
    throw new ServiceError('Product filters must be an object', 400);
  }
  const page = filters.page ?? 1;
  const limit = filters.limit ?? 20;
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new ServiceError('Page must be a positive integer', 400);
  }
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 100) {
    throw new ServiceError('Limit must be an integer between 1 and 100', 400);
  }
  const skip = (page - 1) * limit;
  if (!Number.isSafeInteger(skip) || skip > 1_000_000) {
    throw new ServiceError('Page is too large', 400);
  }

  validateRange(filters.minPrice, filters.maxPrice, 'Price');
  validateRange(filters.minStock, filters.maxStock, 'Stock');
  if (
    (filters.minStock !== undefined && !Number.isSafeInteger(filters.minStock)) ||
    (filters.maxStock !== undefined && !Number.isSafeInteger(filters.maxStock))
  ) {
    throw new ServiceError('Stock filters must be integers', 400);
  }

  const filter: Filter<Product> = { isActive: true };
  if (filters.search !== undefined) {
    if (typeof filters.search !== 'string' || filters.search.trim().length > 200) {
      throw new ServiceError('Search must be a string of at most 200 characters', 400);
    }
    if (filters.search.trim()) {
      filter.$text = { $search: filters.search.trim() };
    }
  }

  if (filters.minPrice !== undefined || filters.maxPrice !== undefined) {
    filter.price = {
      ...(filters.minPrice !== undefined ? { $gte: filters.minPrice } : {}),
      ...(filters.maxPrice !== undefined ? { $lte: filters.maxPrice } : {}),
    };
  }
  if (filters.minStock !== undefined || filters.maxStock !== undefined) {
    filter.stock = {
      ...(filters.minStock !== undefined ? { $gte: filters.minStock } : {}),
      ...(filters.maxStock !== undefined ? { $lte: filters.maxStock } : {}),
    };
  }
  if (filters.unit !== undefined) {
    const units: ProductUnit[] = ['kg', 'gram', 'litre', 'piece', 'dozen', 'pack'];
    if (!units.includes(filters.unit)) {
      throw new ServiceError('Product unit is invalid', 400);
    }
    filter.unit = filters.unit;
  }
  if (filters.isFeatured !== undefined) {
    if (typeof filters.isFeatured !== 'boolean') {
      throw new ServiceError('Featured filter must be a boolean', 400);
    }
    filter.isFeatured = filters.isFeatured;
  }
  if (filters.storeId !== undefined) {
    const storeId = toObjectId(filters.storeId, 'Store ID');
    if (!(await stores().findOne({ _id: storeId, isActive: true }))) {
      return emptySearchResult(page);
    }
    filter.storeId = storeId;
  }
  if (filters.categoryId !== undefined) {
    const categoryId = toObjectId(filters.categoryId, 'Category ID');
    const category = await categories().findOne({ _id: categoryId, isActive: true });
    if (!category || !(await stores().findOne({ _id: category.storeId, isActive: true }))) {
      return emptySearchResult(page);
    }
    filter.categoryId = categoryId;
  }
  if (filters.fixedCategorySlug !== undefined) {
    filter.fixedCategorySlug = filters.fixedCategorySlug;
  }
  if (filters.fixedSubcategorySlug !== undefined) {
    filter.fixedSubcategorySlug = filters.fixedSubcategorySlug;
  }

  const total = await products().countDocuments(filter);
  const sort: Sort =
    filters.sortBy === 'price-low'
      ? { price: 1 as const, _id: 1 as const }
      : filters.sortBy === 'price-high'
        ? { price: -1 as const, _id: 1 as const }
        : filters.sortBy === 'name'
          ? { name: 1 as const, _id: 1 as const }
          : { createdAt: -1 as const, _id: -1 as const };
  const productList = await products()
    .find(filter)
    .skip(skip)
    .limit(limit)
    .sort(sort)
    .toArray();

  return {
    products: productList,
    total,
    page,
    totalPages: Math.ceil(total / limit),
  };
}

export async function getProductById(id: string | ObjectId): Promise<Product | null> {
  const product = await products().findOne({
    _id: toObjectId(id, 'Product ID'),
    isActive: true,
  });
  if (!product || !(await stores().findOne({ _id: product.storeId, isActive: true }))) {
    return null;
  }
  return product;
}

/**
 * Get a single active product by slug (public product detail).
 * Verifies the owning store is active so inactive stores stay invisible.
 */
export async function getProductBySlug(slug: string): Promise<Product | null> {
  if (typeof slug !== 'string' || !slug.trim()) {
    return null;
  }
  const product = await products().findOne({ slug: slug.trim(), isActive: true });
  if (!product || !(await stores().findOne({ _id: product.storeId, isActive: true }))) {
    return null;
  }
  return product;
}

export async function getProductsByStore(
  storeId: ObjectId | string,
  options: { activeOnly?: boolean; requesterProfileId?: ObjectId } = {}
): Promise<Product[]> {
  const id = toObjectId(storeId, 'Store ID');
  const filter: Filter<Product> = { storeId: id };
  if (options.activeOnly === false) {
    const managerId = options.requesterProfileId;
    const manager = managerId
      ? await profiles().findOne({
          _id: managerId,
          role: 'store_manager',
          isActive: true,
          isApproved: true,
          storeId: id,
        })
      : null;
    const store = manager ? await stores().findOne({ _id: id, ownerId: manager._id }) : null;
    if (!manager || !store) {
      throw new ServiceError('Store ownership verification failed', 403);
    }
  } else {
    const store = await stores().findOne({ _id: id, isActive: true });
    if (!store) return [];
    filter.isActive = true;
  }
  return products().find(filter).sort({ createdAt: -1 }).toArray();
}

export async function getProductsByCategory(
  categoryId: ObjectId | string,
  options: { activeOnly?: boolean; requesterProfileId?: ObjectId } = {}
): Promise<Product[]> {
  const id = toObjectId(categoryId, 'Category ID');
  const filter: Filter<Product> = { categoryId: id };
  if (options.activeOnly === false) {
    const managerId = options.requesterProfileId;
    const category = await categories().findOne({ _id: id });
    const manager = managerId
      ? await profiles().findOne({
          _id: managerId,
          role: 'store_manager',
          isActive: true,
          isApproved: true,
          ...(category?._id ? { storeId: category.storeId } : {}),
        })
      : null;
    const store =
      category && manager
        ? await stores().findOne({ _id: category.storeId, ownerId: manager._id })
        : null;
    if (!category || !manager || !store) {
      throw new ServiceError('Store ownership verification failed', 403);
    }
  } else {
    const category = await categories().findOne({ _id: id, isActive: true });
    if (!category) return [];
    const store = await stores().findOne({ _id: category.storeId, isActive: true });
    if (!store) return [];
    filter.isActive = true;
  }
  return products().find(filter).sort({ createdAt: -1 }).toArray();
}

/**
 * Check requested quantities against current active product stock.
 */
export async function checkStock(
  requests: readonly StockRequest[],
  session?: ClientSession
): Promise<
  Array<{
    productId: ObjectId;
    requested: number;
    available: number;
    sufficient: boolean;
    error?: string;
  }>
> {
  if (!Array.isArray(requests)) {
    throw new ServiceError('Stock requests must be an array', 400);
  }
  const normalized = requests.map((request) => ({
    productId: toObjectId(request.productId, 'Product ID'),
    quantity: positiveInteger(request.quantity),
  }));
  const ids = [
    ...new Map(normalized.map(({ productId }) => [productId.toHexString(), productId])).values(),
  ];
  const found = await products()
    .find({ _id: { $in: ids } }, session ? { session } : {})
    .toArray();
  const productsById = new Map(found.map((product) => [product._id!.toHexString(), product]));

  return normalized.map(({ productId, quantity }) => {
    const product = productsById.get(productId.toHexString());
    if (!product) {
      return {
        productId,
        requested: quantity,
        available: 0,
        sufficient: false,
        error: 'Product not found',
      };
    }
    if (!product.isActive) {
      return {
        productId,
        requested: quantity,
        available: product.stock,
        sufficient: false,
        error: 'Product is inactive',
      };
    }
    return {
      productId,
      requested: quantity,
      available: product.stock,
      sufficient: product.stock >= quantity,
      ...(product.stock < quantity ? { error: 'Insufficient stock' } : {}),
    };
  });
}

export async function getLowStockProducts(
  threshold: number,
  managerProfileId: ObjectId
): Promise<Product[]> {
  const stockThreshold = nonNegativeInteger(threshold, 'Stock threshold');
  const manager = await profiles().findOne({
    _id: managerProfileId,
    role: 'store_manager',
    isActive: true,
    isApproved: true,
  });
  if (!manager?.storeId) {
    throw new ServiceError('Approved store manager with an assigned store required', 403);
  }
  const store = await stores().findOne({
    _id: manager.storeId,
    ownerId: managerProfileId,
    isActive: true,
  });
  if (!store) {
    throw new ServiceError('No active store is assigned to this manager', 404);
  }
  return products()
    .find({ storeId: store._id, stock: { $lt: stockThreshold }, isActive: true })
    .sort({ stock: 1, createdAt: -1 })
    .toArray();
}

export async function addStock(
  productId: ObjectId | string,
  quantity: number,
  session?: ClientSession,
  expectedStoreId?: ObjectId | string
): Promise<Product | null> {
  const id = toObjectId(productId, 'Product ID');
  const amount = positiveInteger(quantity);
  const filter: Filter<Product> = {
    _id: id,
    stock: { $lte: Number.MAX_SAFE_INTEGER - amount },
  };
  if (expectedStoreId !== undefined) {
    filter.storeId = toObjectId(expectedStoreId, 'Store ID');
  }
  return products().findOneAndUpdate(
    filter,
    { $inc: { stock: amount }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after', ...(session ? { session } : {}) }
  );
}

/**
 * Atomically deduct stock; no read-then-write window can oversell inventory.
 */
export async function deductStock(
  productId: ObjectId | string,
  quantity: number,
  session?: ClientSession,
  expectedStoreId?: ObjectId | string
): Promise<{ success: boolean; newStock: number; error?: string }> {
  const id = toObjectId(productId, 'Product ID');
  const amount = positiveInteger(quantity);
  const filter: Filter<Product> = {
    _id: id,
    isActive: true,
    stock: { $gte: amount },
  };
  if (expectedStoreId !== undefined) {
    filter.storeId = toObjectId(expectedStoreId, 'Store ID');
  }
  const updated = await products().findOneAndUpdate(
    filter,
    { $inc: { stock: -amount }, $set: { updatedAt: new Date() } },
    { returnDocument: 'after', ...(session ? { session } : {}) }
  );
  if (updated) {
    return { success: true, newStock: updated.stock };
  }

  const product = await products().findOne({ _id: id }, session ? { session } : {});
  if (!product) {
    return { success: false, newStock: 0, error: 'Product not found' };
  }
  if (!product.isActive) {
    return { success: false, newStock: product.stock, error: 'Product is inactive' };
  }
  return { success: false, newStock: product.stock, error: 'Insufficient stock' };
}
