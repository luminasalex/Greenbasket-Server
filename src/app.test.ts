import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { RequestHandler } from 'express';
import defaultApp, { createApp } from './app.js';

test('application parses API JSON and preserves raw Better Auth request bodies', async () => {
  const authHandler: RequestHandler = (req, res) => {
    if (req.body !== undefined) {
      res.status(500).end();
      return;
    }

    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      res.type('text/plain').send(Buffer.concat(chunks).toString('utf8'));
    });
  };
  const app = createApp(authHandler);
  app.post('/__test/body', (req, res) => res.json(req.body));

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const apiResponse = await fetch(`${baseUrl}/__test/body`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ isApproved: true }),
    });
    assert.equal(apiResponse.status, 200);
    assert.deepEqual(await apiResponse.json(), { isApproved: true });

    const authBody = JSON.stringify({ email: 'admin@example.test' });
    const authResponse = await fetch(`${baseUrl}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: authBody,
    });
    assert.equal(authResponse.status, 200);
    assert.equal(await authResponse.text(), authBody);
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});

test('default export is a callable Express app that serves root health check', async () => {
  assert.equal(typeof defaultApp, 'function');

  const server = createServer(defaultApp);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert(address && typeof address !== 'string');
  const baseUrl = `http://127.0.0.1:${address.port}`;

  try {
    const response = await fetch(`${baseUrl}/`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), {
      success: true,
      message: 'GreenBasket server is running',
    });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  }
});
