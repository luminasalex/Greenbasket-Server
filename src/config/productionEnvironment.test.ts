import assert from 'node:assert/strict';
import { test } from 'node:test';
import { validateProductionEnvironment } from './productionEnvironment.js';

const validProductionEnvironment: NodeJS.ProcessEnv = {
  NODE_ENV: 'production',
  BETTER_AUTH_SECRET: 'a'.repeat(32),
  BETTER_AUTH_URL: 'https://api.greenbasket.example',
  CORS_ORIGIN: 'https://greenbasket.example',
};

test('production environment accepts a strong auth secret and HTTPS origins', () => {
  assert.doesNotThrow(() => validateProductionEnvironment(validProductionEnvironment));
});

test('production environment rejects the example auth secret', () => {
  assert.throws(
    () =>
      validateProductionEnvironment({
        ...validProductionEnvironment,
        BETTER_AUTH_SECRET: '<your-better-auth-secret>',
      }),
    /BETTER_AUTH_SECRET must be a non-placeholder value/
  );
});

test('production environment requires HTTPS bare origins for auth and CORS', () => {
  for (const key of ['BETTER_AUTH_URL', 'CORS_ORIGIN'] as const) {
    assert.throws(
      () =>
        validateProductionEnvironment({
          ...validProductionEnvironment,
          [key]: 'http://localhost:3000',
        }),
      new RegExp(`${key} must be a bare HTTPS origin`)
    );
  }
});

test('production environment does not fall back to localhost origins', () => {
  for (const key of ['BETTER_AUTH_URL', 'CORS_ORIGIN'] as const) {
    assert.throws(
      () =>
        validateProductionEnvironment({
          ...validProductionEnvironment,
          [key]: undefined,
        }),
      new RegExp(`${key} must be set to an HTTPS origin`)
    );
  }
});

test('production environment rejects origin values with paths', () => {
  assert.throws(
    () =>
      validateProductionEnvironment({
        ...validProductionEnvironment,
        CORS_ORIGIN: 'https://greenbasket.example/app',
      }),
    /CORS_ORIGIN must be a bare HTTPS origin/
  );
});

test('non-production environment retains local defaults', () => {
  assert.doesNotThrow(() => validateProductionEnvironment({ NODE_ENV: 'development' }));
});
