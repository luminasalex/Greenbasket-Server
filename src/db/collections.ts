import { Collection, Db } from 'mongodb';
import { getDatabase } from '../config/db.js';
import {
  Profile,
  Store,
  Category,
  Product,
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
  carts: 'carts',
  orders: 'orders',
  payments: 'payments',
  addresses: 'addresses',
} as const;

/**
 * Return the connected database instance.
 * Delegates to config/db so connection state and error handling live in one place.
 */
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

export const carts = (): Collection<Cart> => getDb().collection<Cart>(COLLECTIONS.carts);

export const orders = (): Collection<Order> => getDb().collection<Order>(COLLECTIONS.orders);

export const payments = (): Collection<Payment> =>
  getDb().collection<Payment>(COLLECTIONS.payments);

export const addresses = (): Collection<Address> =>
  getDb().collection<Address>(COLLECTIONS.addresses);
