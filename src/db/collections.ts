import { Collection, Db, CreateIndexesOptions, IndexSpecification } from 'mongodb';
import { getDatabase } from '../config/db.js';
import {
  Profile,
  Store,
  Category,
  Product,
  Banner,
  Cart,
  Order,
  Payment,
  Address,
} from '../types/database.js';

/** Collection names (single source of truth). */
export const COLLECTIONS = {
  profiles: 'profiles',
  stores: 'stores',
  categories: 'categories',
  products: 'products',
  banners: 'banners',
  carts: 'carts',
  orders: 'orders',
  payments: 'payments',
  addresses: 'addresses',
} as const;

/**
 * Index declaration for each collection.
 * Declared once here and applied via scripts/ensureIndexes.ts.
 * `payments.orderId` is intentionally NOT unique to support payment retries.
 */
export type IndexSpec = {
  keys: IndexSpecification;
  options?: CreateIndexesOptions;
};

export const INDEXES: Record<keyof typeof COLLECTIONS, IndexSpec[]> = {
  profiles: [
    { keys: { betterAuthId: 1 }, options: { unique: true } },
    { keys: { email: 1 }, options: { unique: true } },
    { keys: { role: 1 } },
    { keys: { isApproved: 1 } },
  ],
  stores: [{ keys: { slug: 1 }, options: { unique: true } }, { keys: { ownerId: 1 } }],
  categories: [
    { keys: { storeId: 1, slug: 1 }, options: { unique: true } },
    { keys: { parentId: 1 } },
  ],
  products: [
    { keys: { slug: 1 }, options: { unique: true } },
    { keys: { storeId: 1 } },
    { keys: { categoryId: 1 } },
    { keys: { stock: 1 } },
    { keys: { isActive: 1 } },
    { keys: { unit: 1 } },
    { keys: { name: 'text', description: 'text' } },
  ],
  banners: [{ keys: { isActive: 1, sortOrder: 1, createdAt: 1, _id: 1 } }],
  carts: [{ keys: { userId: 1 }, options: { unique: true } }],
  orders: [
    { keys: { userId: 1 } },
    { keys: { storeId: 1 } },
    { keys: { status: 1 } },
    { keys: { paymentStatus: 1 } },
    { keys: { paymentStatus: 1, createdAt: 1, status: 1 } },
    { keys: { paymentProvider: 1, paymentStatus: 1, createdAt: 1, status: 1 } },
  ],
  payments: [
    { keys: { transactionId: 1 }, options: { unique: true, sparse: true } },
    // COD is one unpaid collection record per order; SSLCommerz retries remain allowed.
    {
      keys: { orderId: 1, provider: 1 },
      options: {
        unique: true,
        partialFilterExpression: { provider: 'cod' },
      },
    },
    // At most one active SSLCommerz attempt per order; failed history is retained.
    {
      keys: { orderId: 1, provider: 1, status: 1 },
      options: {
        unique: true,
        partialFilterExpression: { provider: 'sslcommerz', status: 'pending' },
      },
    },
    // orderId remains non-unique for SSLCommerz/payment retries.
    { keys: { orderId: 1 } },
    { keys: { status: 1 } },
  ],
  addresses: [{ keys: { userId: 1 } }],
};

/**
 * Return the connected database instance.
 * Delegates to config/db so connection state and error handling live in one place.
 */
export { getDatabase } from '../config/db.js';
export { getMongoClient } from '../config/db.js';

export function getDb(): Db {
  return getDatabase();
}

/** Typed collection references (native driver — no ODM). Resolved lazily. */
export const profiles = (): Collection<Profile> =>
  getDb().collection<Profile>(COLLECTIONS.profiles);

export const stores = (): Collection<Store> => getDb().collection<Store>(COLLECTIONS.stores);

export const categories = (): Collection<Category> =>
  getDb().collection<Category>(COLLECTIONS.categories);

export const products = (): Collection<Product> =>
  getDb().collection<Product>(COLLECTIONS.products);

export const banners = (): Collection<Banner> => getDb().collection<Banner>(COLLECTIONS.banners);

export const carts = (): Collection<Cart> => getDb().collection<Cart>(COLLECTIONS.carts);

export const orders = (): Collection<Order> => getDb().collection<Order>(COLLECTIONS.orders);

export const payments = (): Collection<Payment> =>
  getDb().collection<Payment>(COLLECTIONS.payments);

export const addresses = (): Collection<Address> =>
  getDb().collection<Address>(COLLECTIONS.addresses);
