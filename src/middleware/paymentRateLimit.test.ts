import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import test from 'node:test';
import { createPaymentRateLimiter, getPaymentRateLimitKey } from './paymentRateLimit.js';

test('payment limits use the authenticated customer identity and fall back to the request IP', () => {
  assert.equal(
    getPaymentRateLimitKey('customer-profile-id', '127.0.0.1'),
    'customer:customer-profile-id'
  );
  assert.equal(getPaymentRateLimitKey(undefined, '2001:db8::1'), 'ip:2001:db8::1');
  assert.equal(getPaymentRateLimitKey(undefined, undefined), 'ip:unknown');
});

test('payment rate limits return a safe JSON 429 response with standard headers', async () => {
  const app = express();
  app.post(
    '/initiate',
    createPaymentRateLimiter({
      windowMs: 60_000,
      limit: 1,
      errorMessage: 'Too many payment attempts. Please try again later.',
    }),
    (_req, res) => res.status(201).json({ success: true })
  );
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');

  try {
    const address = server.address();
    if (!address || typeof address === 'string') {
      throw new Error('The payment limiter test server did not start correctly');
    }
    const endpoint = `http://127.0.0.1:${address.port}/initiate`;
    const first = await fetch(endpoint, { method: 'POST' });
    const limited = await fetch(endpoint, { method: 'POST' });

    assert.equal(first.status, 201);
    assert.equal(limited.status, 429);
    assert.equal(limited.headers.get('ratelimit-limit'), '1');
    assert.ok(limited.headers.get('retry-after'));
    assert.deepEqual(await limited.json(), {
      success: false,
      error: 'Too many payment attempts. Please try again later.',
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) reject(error);
        else resolve();
      });
    });
  }
});
