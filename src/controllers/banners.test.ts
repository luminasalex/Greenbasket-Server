import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Request, Response } from 'express';
import { createBannerController } from './banners.js';
import bannerRouter from '../routes/banners.js';
import { createBannerService } from '../services/bannerService.js';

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

const banner = {
  id: '507f1f77bcf86cd799439011',
  imageUrl: 'https://cdn.example.test/banner.jpg',
  redirectUrl: 'https://greenbasket.example.test/offers',
  altText: 'Fresh grocery offers',
  sortOrder: 1,
  isActive: true,
};

function mockService(): ReturnType<typeof createBannerService> {
  return {
    async listActive() {
      return [banner];
    },
    async listAll() {
      return [banner];
    },
    async create() {
      return banner;
    },
    async update() {
      return banner;
    },
    async remove() {},
  };
}

test('public banners route is readable without admin-only middleware', () => {
  const route = bannerRouter.stack.find((layer) => layer.route)?.route;
  assert.ok(route);
  assert.equal(route.path, '/');
  assert.equal(route.stack.length, 1);
});

test('banner controller returns public and admin records with standard API envelopes', async () => {
  const controller = createBannerController(mockService());
  const publicResponse = mockResponse();
  await controller.listActive({} as Request, publicResponse as unknown as Response);
  assert.deepEqual((publicResponse.body as { data: unknown }).data, [banner]);

  const adminResponse = mockResponse();
  await controller.create(
    {
      body: {
        imageUrl: banner.imageUrl,
        redirectUrl: banner.redirectUrl,
        altText: banner.altText,
        sortOrder: banner.sortOrder,
        isActive: banner.isActive,
      },
    } as Request,
    adminResponse as unknown as Response
  );
  assert.equal(adminResponse.statusCode, 201);
  assert.deepEqual((adminResponse.body as { data: unknown }).data, banner);
});
