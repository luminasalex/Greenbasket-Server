import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { ObjectId } from 'mongodb';

interface MockResponse {
  statusCode: number;
  body: unknown;
  status(code: number): MockResponse;
  json(data: unknown): MockResponse;
}

function mockResponse(): MockResponse {
  const res: MockResponse = {
    statusCode: 200,
    body: undefined,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(data: unknown) {
      this.body = data;
      return this;
    },
  };
  return res;
}

function makeRequest(query: Record<string, unknown>): Request {
  return { query } as unknown as Request;
}

test('productsController.list returns paginated filtered products', async () => {
  const expected = {
    products: [{ _id: new ObjectId(), name: 'Almond Milk', price: 4.99 }],
    total: 1,
    page: 2,
    totalPages: 3,
  };
  let receivedFilters: unknown = undefined;
  const searchProducts = mock.fn(async (filters: unknown) => {
    receivedFilters = filters;
    return expected;
  });

  await mock.module('../services/productService.js', {
    namedExports: { searchProducts },
  });
  const { productsController } = await import('../controllers/products.js');

  const storeId = new ObjectId();
  const categoryId = new ObjectId();
  const res = mockResponse();
  await productsController.list(
    makeRequest({
      page: '2',
      limit: '10',
      search: 'milk',
      minPrice: '10',
      maxPrice: '100',
      minStock: '1',
      maxStock: '50',
      unit: 'kg',
      isFeatured: 'true',
      storeId: storeId.toHexString(),
      categoryId: categoryId.toHexString(),
    }),
    res as unknown as Response
  );

  assert.equal(res.statusCode, 200);
  assert.equal((res.body as { success: boolean }).success, true);
  assert.deepEqual((res.body as { data: unknown }).data, expected);

  const filters = receivedFilters as {
    page: number;
    limit: number;
    search: string;
    minPrice: number;
    maxPrice: number;
    unit: string;
    isFeatured: boolean;
    storeId: ObjectId;
    categoryId: ObjectId;
  };
  assert.equal(filters.page, 2);
  assert.equal(filters.limit, 10);
  assert.equal(filters.search, 'milk');
  assert.equal(filters.minPrice, 10);
  assert.equal(filters.maxPrice, 100);
  assert.equal(filters.unit, 'kg');
  assert.equal(filters.isFeatured, true);
  assert.equal(filters.storeId.toHexString(), storeId.toHexString());
  assert.equal(filters.categoryId.toHexString(), categoryId.toHexString());
});

test('productsController.list uses defaults when query params are omitted', async () => {
  let receivedFilters: unknown = undefined;
  const searchProducts = mock.fn(async (filters: unknown) => {
    receivedFilters = filters;
    return { products: [], total: 0, page: 1, totalPages: 0 };
  });

  await mock.module('../services/productService.js', {
    namedExports: { searchProducts },
  });
  const { productsController } = await import('../controllers/products.js');

  const res = mockResponse();
  await productsController.list(makeRequest({}), res as unknown as Response);

  const filters = receivedFilters as { page: number; limit: number };
  assert.equal(filters.page, 1);
  assert.equal(filters.limit, 20);
});

test('productsController.getBySlug returns a product by slug', async () => {
  const product = { _id: new ObjectId(), slug: 'almond-milk', name: 'Almond Milk' };
  let receivedSlug: unknown = undefined;
  const getProductBySlug = mock.fn(async (slug: string) => {
    receivedSlug = slug;
    return product;
  });

  await mock.module('../services/productService.js', {
    namedExports: { getProductBySlug },
  });
  const { productsController } = await import('../controllers/products.js');

  const res = mockResponse();
  await productsController.getBySlug(
    { params: { slug: 'almond-milk' } } as unknown as Request,
    res as unknown as Response
  );

  assert.equal(res.statusCode, 200);
  assert.deepEqual((res.body as { data: unknown }).data, product);
  assert.equal(receivedSlug, 'almond-milk');
});

test('productsController.getBySlug returns 404 when the product is missing', async () => {
  const getProductBySlug = mock.fn(async () => null);

  await mock.module('../services/productService.js', {
    namedExports: { getProductBySlug },
  });
  const { productsController } = await import('../controllers/products.js');

  const res = mockResponse();
  await productsController.getBySlug(
    { params: { slug: 'missing-slug' } } as unknown as Request,
    res as unknown as Response
  );

  assert.equal(res.statusCode, 404);
  assert.equal((res.body as { success: boolean }).success, false);
});
