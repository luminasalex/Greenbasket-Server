import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { ObjectId } from 'mongodb';
import { Product } from '../types/database.js';
import { ServiceError } from '../services/serviceError.js';
import { createManagerProductsController } from './managerProducts.js';
import managerRouter, { approvedManagerAuthorization } from '../routes/manager.js';
import { authenticate } from '../middleware/auth.js';

interface MockResponse {
  statusCode: number;
  body: unknown;
  status(code: number): MockResponse;
  json(data: unknown): MockResponse;
}

function mockResponse(): MockResponse {
  return {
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
}

function makeProduct(storeId: ObjectId): Product {
  return {
    _id: new ObjectId(),
    name: 'Apple',
    slug: 'apple',
    price: 10,
    stock: 5,
    unit: 'kg',
    storeId,
    images: ['https://cdn.example.com/apple.png'],
    isActive: true,
    isFeatured: false,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

test('manager product controller derives the requester from the approved session profile', async () => {
  const managerId = new ObjectId();
  const storeId = new ObjectId();
  let receivedManagerId: ObjectId | string | undefined;
  let receivedStoreIdField = false;
  const controller = createManagerProductsController({
    createProduct: async (profileId, input) => {
      receivedManagerId = profileId;
      receivedStoreIdField = 'storeId' in input;
      return makeProduct(storeId);
    },
  });
  const req = {
    profile: {
      _id: managerId,
      role: 'store_manager',
      isActive: true,
      isApproved: true,
    },
    body: {
      name: 'Apple',
      slug: 'apple',
      price: 10,
      stock: 5,
      unit: 'kg',
      fixedCategorySlug: 'fruits',
      fixedSubcategorySlug: 'fresh-fruits',
      images: ['https://cdn.example.com/apple.png'],
      isActive: true,
      isFeatured: false,
      storeId: new ObjectId().toHexString(),
    },
  } as unknown as Request;

  await assert.rejects(
    controller.create(req, mockResponse() as unknown as Response),
    (error: unknown) => error instanceof Error && error.name === 'ZodError'
  );
  assert.equal(receivedManagerId, undefined);
  assert.equal(receivedStoreIdField, false);

  const validReq = {
    ...req,
    body: {
      name: 'Apple',
      slug: 'apple',
      price: 10,
      stock: 5,
      unit: 'kg',
      fixedCategorySlug: 'fruits',
      fixedSubcategorySlug: 'fresh-fruits',
      images: ['https://cdn.example.com/apple.png'],
      isActive: true,
      isFeatured: false,
    },
  } as Request;
  const res = mockResponse();
  await controller.create(validReq, res as unknown as Response);

  assert.equal(String(receivedManagerId), managerId.toHexString());
  assert.equal(receivedStoreIdField, false);
  assert.equal(res.statusCode, 201);
});

test('manager controller rejects unapproved or inactive profiles before service calls', async () => {
  let calls = 0;
  const controller = createManagerProductsController({
    listProducts: async () => {
      calls += 1;
      return { products: [], total: 0, page: 1, totalPages: 0 };
    },
  });
  const profiles = [
    { _id: new ObjectId(), role: 'store_manager', isActive: true, isApproved: false },
    { _id: new ObjectId(), role: 'store_manager', isActive: false, isApproved: true },
  ];

  for (const profile of profiles) {
    await assert.rejects(
      controller.list(
        { profile, query: {} } as unknown as Request,
        mockResponse() as unknown as Response
      ),
      (error: unknown) => error instanceof ServiceError && error.statusCode === 403
    );
  }
  assert.equal(calls, 0);
});

test('manager product routes require authentication and manager approval', () => {
  const registered = managerRouter.stack
    .filter((layer) => layer.route)
    .map((layer) => {
      const route = layer.route!;
      const methods = (route as unknown as { methods: Record<string, boolean> }).methods;
      return {
        path: route.path,
        stack: route.stack,
        method: Object.keys(methods)[0],
      };
    })
    .filter(
      ({ path }) =>
        String(path).startsWith('/products') || String(path).startsWith('/categories')
    );

  assert.deepEqual(
    registered.map(({ method, path }) => `${method} ${path}`),
    [
      'get /categories',
      'get /categories/catalog',
      'post /categories',
      'get /products',
      'post /products',
      'put /products/:id',
      'delete /products/:id',
      'patch /products/:id/stock',
    ]
  );
  for (const route of registered) {
    assert.equal(route.stack[0]?.handle, authenticate);
    assert.equal(route.stack[1]?.handle, approvedManagerAuthorization[1]);
    assert.equal(
      route.stack.length,
      route.method === 'get' && String(route.path).startsWith('/categories') ? 3 : 4
    );
  }
});
