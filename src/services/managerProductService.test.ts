import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Filter, ObjectId } from 'mongodb';
import { Category, Product, Profile, Store } from '../types/database.js';
import { ManagerProductDataStore, createManagerProductService } from './managerProductService.js';
import { ServiceError } from './serviceError.js';
import {
  managerProductCreateSchema,
  managerProductListQuerySchema,
} from '../validators/schemas.js';

const now = new Date('2026-12-22T10:00:00.000Z');

function makeProfile(storeId: ObjectId, overrides: Partial<Profile> = {}): Profile {
  return {
    _id: new ObjectId(),
    betterAuthId: `auth-${new ObjectId().toHexString()}`,
    email: 'manager@example.com',
    name: 'Store Manager',
    role: 'store_manager',
    isActive: true,
    isApproved: true,
    storeId,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makeStore(ownerId: ObjectId, overrides: Partial<Store> = {}): Store {
  return {
    _id: new ObjectId(),
    name: 'Green Market',
    slug: `green-market-${new ObjectId().toHexString()}`,
    ownerId,
    isActive: true,
    acceptsCod: true,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
    ...overrides,
  };
}

function makeCategory(storeId: ObjectId): Category {
  return {
    _id: new ObjectId(),
    name: 'Produce',
    slug: `produce-${new ObjectId().toHexString()}`,
    parentId: null,
    storeId,
    isActive: true,
    createdAt: new Date('2026-12-01T00:00:00.000Z'),
    updatedAt: new Date('2026-12-01T00:00:00.000Z'),
  };
}

function makeProduct(storeId: ObjectId, overrides: Partial<Product> = {}): Product {
  return {
    _id: new ObjectId(),
    name: 'Apple',
    slug: `apple-${new ObjectId().toHexString()}`,
    description: 'Fresh apples',
    price: 10,
    discountPrice: 8,
    stock: 7,
    unit: 'kg',
    storeId,
    images: ['https://cdn.example.com/apple.png'],
    isActive: true,
    isFeatured: false,
    createdAt: new Date('2026-12-10T00:00:00.000Z'),
    updatedAt: new Date('2026-12-10T00:00:00.000Z'),
    ...overrides,
  };
}

function makeFakeStore(config: {
  managers: Profile[];
  stores: Store[];
  categories?: Category[];
  products?: Product[];
}) {
  const products = config.products ?? [];
  const categories = config.categories ?? [];
  const captured: {
    listFilter?: Filter<Product>;
    listSkip?: number;
    listLimit?: number;
    created?: Omit<Product, '_id'>;
    updateFilter?: { id: ObjectId; storeId: ObjectId };
    stockAdjustment?: { id: ObjectId; storeId: ObjectId; adjustment: number };
  } = {};

  function matchingProducts(storeId: ObjectId): Product[] {
    return products.filter((product) => product.storeId.equals(storeId));
  }

  const store: ManagerProductDataStore = {
    async findManagerById(id) {
      return config.managers.find((manager) => manager._id?.equals(id)) ?? null;
    },
    async findOwnedActiveStore(storeId, ownerId) {
      return (
        config.stores.find(
          (item) => item._id?.equals(storeId) && item.ownerId.equals(ownerId) && item.isActive
        ) ?? null
      );
    },
    async findCategoryById(id) {
      return categories.find((category) => category._id?.equals(id)) ?? null;
    },
    async listCategories(storeId) {
      return categories.filter((category) => category.storeId.equals(storeId) && category.isActive);
    },
    async ensureCategory(storeId, template, updatedAt) {
      const existing = categories.find(
        (category) =>
          category.storeId.equals(storeId) && category.slug === template.slug
      );
      if (existing) {
        existing.isActive = true;
        existing.updatedAt = updatedAt;
        return existing;
      }

      const category: Category = {
        _id: new ObjectId(),
        name: template.name,
        slug: template.slug,
        parentId: null,
        storeId,
        isActive: true,
        createdAt: updatedAt,
        updatedAt,
      };
      categories.push(category);
      return category;
    },
    async listProducts(filter, skip, limit) {
      captured.listFilter = filter;
      captured.listSkip = skip;
      captured.listLimit = limit;
      const storeId = filter.storeId;
      if (!(storeId instanceof ObjectId)) return [];
      return matchingProducts(storeId).slice(skip, skip + limit);
    },
    async countProducts(filter) {
      const storeId = filter.storeId;
      return storeId instanceof ObjectId ? matchingProducts(storeId).length : 0;
    },
    async createProduct(product) {
      captured.created = product;
      const created = { ...product, _id: new ObjectId() };
      products.push(created);
      return created;
    },
    async findProductById(id, storeId) {
      return (
        products.find((product) => product._id?.equals(id) && product.storeId.equals(storeId)) ??
        null
      );
    },
    async updateProduct(id, storeId, updates, updatedAt) {
      captured.updateFilter = { id, storeId };
      const product = products.find((item) => item._id?.equals(id) && item.storeId.equals(storeId));
      if (!product) return null;
      Object.assign(product, updates, { updatedAt });
      return product;
    },
    async deactivateProduct(id, storeId, updatedAt) {
      const product = products.find((item) => item._id?.equals(id) && item.storeId.equals(storeId));
      if (!product) return null;
      product.isActive = false;
      product.updatedAt = updatedAt;
      return product;
    },
    async adjustStock(id, storeId, adjustment, updatedAt) {
      captured.stockAdjustment = { id, storeId, adjustment };
      const product = products.find((item) => item._id?.equals(id) && item.storeId.equals(storeId));
      if (
        !product ||
        product.stock < 0 ||
        product.stock > Number.MAX_SAFE_INTEGER ||
        product.stock + adjustment < 0 ||
        product.stock + adjustment > Number.MAX_SAFE_INTEGER
      ) {
        return null;
      }
      product.stock += adjustment;
      product.updatedAt = updatedAt;
      return product;
    },
  };

  return { store, captured, products };
}

function createProductInput(categoryId?: ObjectId) {
  return managerProductCreateSchema.parse({
    name: 'Pear',
    slug: 'pear',
    description: 'Fresh pears',
    price: 12.5,
    stock: 4,
    unit: 'kg',
    fixedCategorySlug: 'fruits',
    fixedSubcategorySlug: 'fresh-fruits',
    ...(categoryId ? { categoryId: categoryId.toHexString() } : {}),
    images: ['https://cdn.example.com/pear.png'],
    isActive: true,
    isFeatured: false,
  });
}

test('manager product listing derives the store filter from the approved session profile', async () => {
  const storeAId = new ObjectId();
  const managerA = makeProfile(storeAId);
  const storeA = makeStore(managerA._id!, { _id: storeAId });
  const managerB = makeProfile(new ObjectId());
  const storeB = makeStore(managerB._id!, { _id: managerB.storeId });
  const fake = makeFakeStore({
    managers: [managerA, managerB],
    stores: [storeA, storeB],
    products: [makeProduct(storeAId), makeProduct(storeAId), makeProduct(storeB._id!)],
  });
  const service = createManagerProductService({ store: fake.store, now: () => now });
  const query = managerProductListQuerySchema.parse({
    page: '2',
    limit: '1',
    search: 'Apple',
    isActive: 'true',
  });

  const result = await service.listProducts(managerA._id!, query);

  assert.equal(fake.captured.listFilter?.storeId instanceof ObjectId, true);
  assert.ok((fake.captured.listFilter?.storeId as ObjectId).equals(storeAId));
  assert.equal(fake.captured.listSkip, 1);
  assert.equal(fake.captured.listLimit, 1);
  assert.equal(result.total, 2);
  assert.equal(result.products.length, 1);
  assert.ok(result.products.every((product) => product.storeId.equals(storeAId)));
});

test('manager category listing returns only active categories from the owned store', async () => {
  const storeId = new ObjectId();
  const manager = makeProfile(storeId);
  const ownedStore = makeStore(manager._id!, { _id: storeId });
  const activeCategory = makeCategory(storeId);
  const inactiveCategory = makeCategory(storeId);
  inactiveCategory.isActive = false;
  const foreignCategory = makeCategory(new ObjectId());
  const fake = makeFakeStore({
    managers: [manager],
    stores: [ownedStore],
    categories: [activeCategory, inactiveCategory, foreignCategory],
  });
  const service = createManagerProductService({ store: fake.store });

  const result = await service.listCategories(manager._id!);

  assert.deepEqual(result.map((category) => category._id), [activeCategory._id]);
});

test('manager can add common categories only to their own store', async () => {
  const storeId = new ObjectId();
  const manager = makeProfile(storeId);
  const ownedStore = makeStore(manager._id!, { _id: storeId });
  const fake = makeFakeStore({
    managers: [manager],
    stores: [ownedStore],
  });
  const service = createManagerProductService({ store: fake.store, now: () => now });

  const first = await service.addCategoryFromCatalog(manager._id!, 'fresh-produce');
  const repeated = await service.addCategoryFromCatalog(manager._id!, 'fresh-produce');

  assert.ok(first._id?.equals(repeated._id!));
  assert.ok(first.storeId.equals(storeId));
  assert.equal(first.name, 'Fresh Produce');
  await assert.rejects(
    service.addCategoryFromCatalog(manager._id!, 'unlisted-category'),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 400
  );
});

test('manager product APIs reject unapproved, inactive, or non-owning managers', async () => {
  const storeId = new ObjectId();
  const unapproved = makeProfile(storeId, { isApproved: false });
  const inactive = makeProfile(storeId, { isActive: false });
  const foreignManager = makeProfile(storeId);
  const foreignStore = makeStore(new ObjectId(), { _id: storeId });
  const fake = makeFakeStore({
    managers: [unapproved, inactive, foreignManager],
    stores: [foreignStore],
  });
  const service = createManagerProductService({ store: fake.store });
  const query = managerProductListQuerySchema.parse({});

  for (const manager of [unapproved, inactive, foreignManager]) {
    await assert.rejects(
      service.listProducts(manager._id!, query),
      (error: unknown) => error instanceof ServiceError && error.statusCode === 403
    );
    await assert.rejects(
      service.listCategories(manager._id!),
      (error: unknown) => error instanceof ServiceError && error.statusCode === 403
    );
  }
});

test('product creation assigns the owned store and validates category ownership', async () => {
  const storeId = new ObjectId();
  const manager = makeProfile(storeId);
  const ownedStore = makeStore(manager._id!, { _id: storeId });
  const category = makeCategory(storeId);
  const foreignCategory = makeCategory(new ObjectId());
  const fake = makeFakeStore({
    managers: [manager],
    stores: [ownedStore],
    categories: [category, foreignCategory],
  });
  const service = createManagerProductService({ store: fake.store, now: () => now });

  const created = await service.createProduct(manager._id!, createProductInput(category._id));

  assert.ok(created.storeId.equals(storeId));
  assert.ok(created.categoryId?.equals(category._id!));
  assert.equal(created.createdAt, now);
  assert.equal(created.updatedAt, now);
  assert.equal(fake.products.length, 1);

  await assert.rejects(
    service.createProduct(manager._id!, createProductInput(foreignCategory._id)),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 404
  );
  assert.equal(fake.products.length, 1);
});

test('product updates preserve omitted fields, reject invalid merged prices, and block other stores', async () => {
  const storeAId = new ObjectId();
  const managerA = makeProfile(storeAId);
  const storeA = makeStore(managerA._id!, { _id: storeAId });
  const managerB = makeProfile(new ObjectId());
  const storeB = makeStore(managerB._id!, { _id: managerB.storeId });
  const ownProduct = makeProduct(storeAId);
  const foreignProduct = makeProduct(storeB._id!);
  const fake = makeFakeStore({
    managers: [managerA, managerB],
    stores: [storeA, storeB],
    products: [ownProduct, foreignProduct],
  });
  const service = createManagerProductService({ store: fake.store, now: () => now });

  const updated = await service.updateProduct(managerA._id!, ownProduct._id!, {
    name: 'Royal Apple',
  });
  assert.equal(updated.name, 'Royal Apple');
  assert.equal(updated.description, ownProduct.description);
  assert.equal(updated.stock, 7);
  assert.equal(updated.createdAt, ownProduct.createdAt);
  assert.ok(fake.captured.updateFilter?.storeId.equals(storeAId));

  await assert.rejects(
    service.updateProduct(managerA._id!, ownProduct._id!, { price: 5 }),
    (error: unknown) => error instanceof Error && error.name === 'ZodError'
  );
  await assert.rejects(
    service.updateProduct(managerB._id!, ownProduct._id!, { name: 'Other store' }),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 404
  );
});

test('delete deactivates only an owned product and preserves its record', async () => {
  const storeAId = new ObjectId();
  const managerA = makeProfile(storeAId);
  const storeA = makeStore(managerA._id!, { _id: storeAId });
  const managerB = makeProfile(new ObjectId());
  const storeB = makeStore(managerB._id!, { _id: managerB.storeId });
  const ownProduct = makeProduct(storeAId);
  const fake = makeFakeStore({
    managers: [managerA, managerB],
    stores: [storeA, storeB],
    products: [ownProduct],
  });
  const service = createManagerProductService({ store: fake.store, now: () => now });

  const deactivated = await service.deleteProduct(managerA._id!, ownProduct._id!);
  assert.equal(deactivated.isActive, false);
  assert.equal(fake.products.length, 1);
  assert.ok(fake.products[0].storeId.equals(storeAId));

  await assert.rejects(
    service.deleteProduct(managerB._id!, ownProduct._id!),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 404
  );
});

test('stock adjustments are bounded, atomic, and scoped to the manager store', async () => {
  const storeId = new ObjectId();
  const manager = makeProfile(storeId);
  const ownedStore = makeStore(manager._id!, { _id: storeId });
  const product = makeProduct(storeId, { stock: 7 });
  const fake = makeFakeStore({
    managers: [manager],
    stores: [ownedStore],
    products: [product],
  });
  const service = createManagerProductService({ store: fake.store, now: () => now });

  const adjusted = await service.adjustStock(manager._id!, product._id!, -2);
  assert.equal(adjusted.stock, 5);
  assert.equal(fake.captured.stockAdjustment?.adjustment, -2);

  await assert.rejects(
    service.adjustStock(manager._id!, product._id!, -6),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );
  assert.equal(product.stock, 5);

  await assert.rejects(
    service.adjustStock(manager._id!, product._id!, 0),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 400
  );
  await assert.rejects(
    service.adjustStock(manager._id!, new ObjectId(), 1),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 404
  );

  product.stock = Number.MAX_SAFE_INTEGER;
  await assert.rejects(
    service.adjustStock(manager._id!, product._id!, 1),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );

  product.stock = -1;
  await assert.rejects(
    service.adjustStock(manager._id!, product._id!, 1),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 409
  );
});
