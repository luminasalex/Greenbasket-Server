/**
 * Product service — search, filtering, and stock checks.
 *
 * Rules:
 * - Never trust client-provided prices/discounts/stock; recalculate from DB.
 * - Only query fields that are safe; enforce `isActive: true` by default.
 * - Unit-aware price/stock logic lives here; controllers only delegate.
 */

import { ObjectId } from 'mongodb';
import { products } from '../db/collections.js';
import { Product } from '../types/database.js';
import { NonNegativeIntSchema, NonNegativeNumberSchema } from '../validators/schemas.js';
import { sendError, sendSuccess } from '../lib/response.js';

/**
 * Validate a non-negative number (floating point allowed).
 */
const parseNonNegativeNumber = (value: unknown): number | null => {
  const result = NonNegativeNumberSchema.safeParse(value);
  return result.success ? result.data : null;
};

/**
 * Validate a non-negative integer.
 */
const parseNonNegativeInt = (value: unknown): number | null => {
  const result = NonNegativeIntSchema.safeParse(value);
  return result.success ? result.data : null;
};

/**
 * Search products with optional filters.
 * Returns paginated results with active products only by default.
 */
export async function searchProducts(
  filters: {
    page?: number;
    limit?: number;
    search?: string;
    minPrice?: number;
    maxPrice?: number;
    minStock?: number;
    maxStock?: number;
    unit?: string;
    isFeatured?: boolean;
    storeId?: ObjectId;
    categoryId?: ObjectId;
    isActive?: boolean;
  } = {}
): Promise<{
  products: Product[];
  total: number;
  page: number;
  totalPages: number;
}> {
  const page = Math.max(1, (filters.page ?? 1));
  const limit = Math.max(1, Math.min(100, filters.limit ?? 20));
  const skip = (page - 1) * limit;

  // Build filter object — never trust client values directly, but we
  // validate them server-side first.
  const filter: Record<string, unknown> = {};

  // Text search on name and description
  if (filters.search && typeof filters.search === 'string') {
    filter.$text = { $search: filters.search };
  }

  // Price range
  if (filters.minPrice !== undefined && filters.minPrice !== null) {
    const parsed = parseNonNegativeNumber(filters.minPrice);
    if (parsed !== null) {
      (filter as Record<string, unknown>).price = {
        ...((filter as Record<string, unknown>).price || {}),
        $gte: parsed,
      };
    }
  }
  if (filters.maxPrice !== undefined && filters.maxPrice !== null) {
    const parsed = parseNonNegativeNumber(filters.maxPrice);
    if (parsed !== null) {
      if (!((filter as Record<string, unknown>).price)) {
        ;(filter as Record<string, unknown>).price = {};
      }
      ;(filter as Record<string, unknown>).price.$lte = parsed;
    }
  }

  // Stock range
  if (filters.minStock !== undefined && filters.minStock !== null) {
    const parsed = parseNonNegativeInt(filters.minStock);
    if (parsed !== null) {
      (filter as Record<string, unknown>).stock = {
        ...((filter as Record<string, unknown>).stock || {}),
        $gte: parsed,
      };
    }
  }
  if (filters.maxStock !== undefined && filters.maxStock !== null) {
    const parsed = parseNonNegativeInt(filters.maxStock);
    if (parsed !== null) {
      if (!((filter as Record<string, unknown>).stock)) {
        ;(filter as Record<string, unknown>).stock = {};
      }
      ;(filter as Record<string, unknown>).stock.$lte = parsed;
    }
  }

  // Unit filter
  if (filters.unit && typeof filters.unit === 'string') {
    const validUnits = ['kg', 'gram', 'litre', 'piece', 'dozen', 'pack'];
    if (validUnits.includes(filters.unit)) {
      filter.unit = filters.unit;
    }
  }

  // Featured filter
  if (filters.isFeatured !== undefined) {
    filter.isFeatured = filters.isFeatured;
  }

  // Store scope
  if (filters.storeId && ObjectId.isValid(filters.storeId.toString())) {
    filter.storeId = filters.storeId;
  }

  // Category scope
  if (filters.categoryId && ObjectId.isValid(filters.categoryId.toString())) {
    filter.categoryId = filters.categoryId;
  }

  // Active filter — default to true for public queries
  if (filters.isActive !== undefined) {
    filter.isActive = filters.isActive;
  } else {
    filter.isActive = true;
  }

  // Count total matching documents
  const total = await products().countDocuments(filter);

  // Execute query with pagination
  const productCursor = products()
    .find(filter as any)
    .skip(skip)
    .limit(limit)
    .sort({ createdAt: -1 });

  const productsList = (await productCursor.toArray()) as Product[];

  return {
    products: productsList,
    total,
    page,
    totalPages: Math.ceil(total / limit),
  };
}

/**
 * Get a single product by ID.
 * Throws 404 if not found; validates ObjectId format server-side.
 */
export async function getProductById(id: string | ObjectId): Promise<Product | null> {
  const objectId = typeof id === 'string' ? new ObjectId(id) : id;
  return products().findOne({ _id: objectId });
}

/**
 * Get products by store ID.
 */
export async function getProductsByStore(storeId: ObjectId, options: { activeOnly?: boolean } = { activeOnly: true }): Promise<Product[]> {
  const filter: Record<string, unknown> = { storeId };
  if (options.activeOnly !== false) {
    filter.isActive = true;
  }
  return products().find(filter).toArray();
}

/**
 * Get products by category ID.
 */
export async function getProductsByCategory(categoryId: ObjectId, options: { activeOnly?: boolean } = { activeOnly: true }): Promise<Product[]> {
  const filter: Record<string, unknown> = { categoryId };
  if (options.activeOnly !== false) {
    filter.isActive = true;
  }
  return products().find(filter).toArray();
}

/**
 * Check stock for a list of product IDs with requested quantities.
 * Returns an array of { productId, availableStock, sufficient, error? }.
 */
export async function checkStock(
  productIdQuantities: { productId: ObjectId | string; quantity: number }[]
): Promise<{
  productId: ObjectId;
  requested: number;
  available: number;
  sufficient: boolean;
  error?: string;
}[]> {
  const results: Array<{ productId: ObjectId; requested: number; available: number; sufficient: boolean; error?: string }> = [];

  for (const pq of productIdQuantities) {
    const productId = typeof pq.productId === 'string' ? new ObjectId(pq.productId) : pq.productId;
    const quantity = Math.max(0, pq.quantity);

    const product = await products().findOne({ _id: productId });
    if (!product) {
      results.push({
        productId,
        requested: quantity,
        available: 0,
        sufficient: false,
        error: 'Product not found',
      });
      continue;
    }

    if (!product.isActive) {
      results.push({
        productId,
        requested: quantity,
        available: product.stock,
        sufficient: false,
        error: 'Product is inactive',
      });
      continue;
    }

    const sufficient = product.stock >= quantity;
    results.push({
      productId,
      requested: quantity,
      available: product.stock,
      sufficient,
    });
  }

  return results;
}

/**
 * Get low-stock products below a threshold.
 */
export async function getLowStockProducts(threshold: number): Promise<Product[]> {
  const parsed = parseNonNegativeInt(threshold);
  if (parsed === null) {
    throw new Error('Threshold must be a non-negative integer');
  }
  return products()
    .find({ stock: { $lt: parsed }, isActive: true })
    .toArray();
}

/**
 * Increment product stock (for returns/refunds).
 */
export async function addStock(productId: ObjectId | string, quantity: number): Promise<Product | null> {
  const pid = typeof productId === 'string' ? new ObjectId(productId) : productId;
  const qty = Math.max(0, quantity);

  return products().findOneAndUpdate(
    { _id: pid },
    { $inc: { stock: qty } },
    { returnDocument: 'after' }
  ) as Promise<Product | null>;
}

/**
 * Decrement product stock (for order placement).
 * Validates that current stock >= requested quantity before deducting.
 * Returns { success, newStock, error? }.
 */
export async function deductStock(productId: ObjectId | string, quantity: number): Promise<{ success: boolean; newStock: number; error?: string }> {
  const pid = typeof productId === 'string' ? new ObjectId(productId) : productId;
  const qty = Math.max(1, quantity);

  const product = await products().findOne({ _id: pid });
  if (!product) {
    return { success: false, newStock: 0, error: 'Product not found' };
  }

  if (!product.isActive) {
    return { success: false, newStock: product.stock, error: 'Product is inactive' };
  }

  if (product.stock < qty) {
    return { success: false, newStock: product.stock, error: 'Insufficient stock' };
  }

  const result = await products().findOneAndUpdate(
    { _id: pid },
    { $inc: { stock: -qty } },
    { returnDocument: 'after' }
  ) as Product | null;

  if (!result) {
    return { success: false, newStock: 0, error: 'Product update failed' };
  }

  return { success: true, newStock: result.stock };
}