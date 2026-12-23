import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Filter, ObjectId } from 'mongodb';
import { Banner } from '../types/database.js';
import { ServiceError } from './serviceError.js';
import { BannerDataStore, createBannerService } from './bannerService.js';

const fixedNow = new Date('2026-12-23T00:00:00.000Z');

function makeBanner(overrides: Partial<Banner> = {}): Banner {
  return {
    _id: new ObjectId(),
    imageUrl: 'https://cdn.example.test/banner.jpg',
    redirectUrl: 'https://greenbasket.example.test/shop',
    altText: 'Fresh produce offer',
    sortOrder: 1,
    isActive: true,
    createdAt: fixedNow,
    updatedAt: fixedNow,
    ...overrides,
  };
}

function createMemoryStore(initial: Banner[] = []) {
  const records = [...initial];
  const filters: Filter<Banner>[] = [];
  const store: BannerDataStore = {
    async list(filter) {
      filters.push(filter);
      return records.filter(
        (banner) => filter.isActive === undefined || banner.isActive === filter.isActive
      );
    },
    async create(banner) {
      const created = { ...banner, _id: new ObjectId() };
      records.push(created);
      return created;
    },
    async update(id, input, updatedAt) {
      const index = records.findIndex((banner) => banner._id?.equals(id));
      if (index < 0) return null;
      const updated = { ...records[index]!, ...input, updatedAt };
      records[index] = updated;
      return updated;
    },
    async remove(id) {
      const index = records.findIndex((banner) => banner._id?.equals(id));
      if (index < 0) return false;
      records.splice(index, 1);
      return true;
    },
  };
  return { store, records, filters };
}

const validInput = {
  imageUrl: 'https://cdn.example.test/spring.jpg',
  redirectUrl: 'https://greenbasket.example.test/offers',
  altText: 'Spring grocery offers',
  sortOrder: 2,
  isActive: true,
};

test('lists active banners publicly and exposes status in admin listings', async () => {
  const active = makeBanner();
  const inactive = makeBanner({
    _id: new ObjectId(),
    isActive: false,
    sortOrder: 2,
  });
  const { store, filters } = createMemoryStore([active, inactive]);
  const service = createBannerService({ store });

  assert.deepEqual(await service.listActive(), [
    {
      id: active._id!.toHexString(),
      imageUrl: active.imageUrl,
      redirectUrl: active.redirectUrl,
      altText: active.altText,
      sortOrder: active.sortOrder,
      isActive: true,
    },
  ]);
  assert.deepEqual(await service.listAll(), [
    {
      id: active._id!.toHexString(),
      imageUrl: active.imageUrl,
      redirectUrl: active.redirectUrl,
      altText: active.altText,
      sortOrder: active.sortOrder,
      isActive: true,
    },
    {
      id: inactive._id!.toHexString(),
      imageUrl: inactive.imageUrl,
      redirectUrl: inactive.redirectUrl,
      altText: inactive.altText,
      sortOrder: 2,
      isActive: false,
    },
  ]);
  assert.deepEqual(filters, [{ isActive: true }, {}]);
});

test('creates and updates banners with validated URLs and timestamps', async () => {
  const { store, records } = createMemoryStore();
  const service = createBannerService({ store, now: () => fixedNow });

  const created = await service.create(validInput);
  assert.equal(created.imageUrl, validInput.imageUrl);
  assert.equal(created.redirectUrl, validInput.redirectUrl);
  assert.equal(created.sortOrder, 2);
  assert.equal(records[0]?.createdAt, fixedNow);
  assert.equal(records[0]?.updatedAt, fixedNow);

  const updatedInput = { ...validInput, altText: 'Updated offer', isActive: false };
  const updated = await service.update(created.id, updatedInput);
  assert.equal(updated.altText, 'Updated offer');
  assert.equal(updated.isActive, false);
  assert.equal(records[0]?.updatedAt, fixedNow);
});

test('rejects unsafe URLs, invalid identifiers, and missing banners', async () => {
  const { store } = createMemoryStore();
  const service = createBannerService({ store });

  await assert.rejects(
    service.create({ ...validInput, redirectUrl: 'javascript:alert(1)' }),
    (error: unknown) => error instanceof Error
  );
  await assert.rejects(
    service.update('not-an-object-id', validInput),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 400
  );
  await assert.rejects(
    service.update(new ObjectId().toHexString(), validInput),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 404
  );
  await assert.rejects(
    service.remove(new ObjectId().toHexString()),
    (error: unknown) => error instanceof ServiceError && error.statusCode === 404
  );
});
