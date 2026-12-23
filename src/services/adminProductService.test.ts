import assert from 'node:assert/strict';
import test from 'node:test';
import { ObjectId } from 'mongodb';
import { Category, Product, Profile, Store } from '../types/database.js';
import {
  AdminProductDataStore,
  createAdminProductService,
} from './adminProductService.js';
import { ServiceError } from './serviceError.js';

function setup(isStoreActive = true) {
  const adminId = new ObjectId();
  const storeId = new ObjectId();
  const categoryId = new ObjectId();
  const admin: Profile = {
    _id: adminId,
    betterAuthId: 'auth-admin',
    email: 'admin@example.test',
    name: 'Admin',
    role: 'admin',
    isActive: true,
    isApproved: true,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
  const store: Store = {
    _id: storeId,
    name: 'Fresh Market',
    slug: 'fresh-market',
    ownerId: adminId,
    isActive: isStoreActive,
    acceptsCod: true,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
  const category: Category = {
    _id: categoryId,
    name: 'Produce',
    slug: 'produce',
    parentId: null,
    storeId,
    isActive: true,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
  let savedProduct: Product | null = null;
  const dataStore: AdminProductDataStore = {
    findProfile: async (id) => (id.equals(adminId) ? admin : null),
    findProduct: async (id) =>
      savedProduct?._id?.equals(id) ? savedProduct : null,
    findStore: async (id) => (id.equals(storeId) ? store : null),
    findCategory: async (id) => (id.equals(categoryId) ? category : null),
    listProducts: async () => (savedProduct ? [savedProduct] : []),
    countProducts: async () => (savedProduct ? 1 : 0),
    createProduct: async (product) => {
      savedProduct = { ...product, _id: new ObjectId() };
      return savedProduct;
    },
    updateProduct: async (_id, updates) => {
      if (!savedProduct) return null;
      savedProduct = { ...savedProduct, ...updates };
      return savedProduct;
    },
    deactivateProduct: async (_id, updatedAt) => {
      if (!savedProduct) return null;
      savedProduct = { ...savedProduct, isActive: false, updatedAt };
      return savedProduct;
    },
  };
  const service = createAdminProductService({
    store: dataStore,
    now: () => new Date('2026-01-01T00:00:00.000Z'),
  });
  return { adminId, storeId, categoryId, service, getProduct: () => savedProduct };
}

const productInput = (storeId: ObjectId, categoryId: ObjectId) => ({
  name: 'Apples',
  slug: 'apples',
  description: 'Fresh apples',
  price: 4.5,
  stock: 12,
  unit: 'kg',
  fixedCategorySlug: 'fruits',
  fixedSubcategorySlug: 'fresh-fruits',
  storeId: storeId.toHexString(),
  categoryId: categoryId.toHexString(),
  images: ['https://images.example.test/apples.jpg'],
  isActive: true,
  isFeatured: false,
});

test('admin product service creates catalog products with validated active references', async () => {
  const { adminId, storeId, categoryId, service } = setup();
  const product = await service.createProduct(
    adminId,
    productInput(storeId, categoryId),
  );

  assert.equal(product.name, 'Apples');
  assert.ok(product.storeId.equals(storeId));
  assert.ok(product.categoryId?.equals(categoryId));
  assert.equal(product.createdAt.toISOString(), '2026-01-01T00:00:00.000Z');
});

test('admin product service rejects inactive stores and non-admin callers', async () => {
  const inactiveStoreSetup = setup(false);
  await assert.rejects(
    inactiveStoreSetup.service.createProduct(
      inactiveStoreSetup.adminId,
      productInput(inactiveStoreSetup.storeId, inactiveStoreSetup.categoryId),
    ),
    (error: unknown) =>
      error instanceof ServiceError &&
      error.statusCode === 400 &&
      error.message.includes('active store'),
  );

  const activeSetup = setup();
  await assert.rejects(
    activeSetup.service.createProduct(new ObjectId(), productInput(activeSetup.storeId, activeSetup.categoryId)),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 403,
  );
});
