const PRODUCTION_ORIGIN_KEYS = ['BETTER_AUTH_URL', 'CORS_ORIGIN'] as const;

export function validateProductionEnvironment(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== 'production') return;

  const authSecret = env.BETTER_AUTH_SECRET?.trim();
  if (
    !authSecret ||
    authSecret.length < 32 ||
    (authSecret.startsWith('<') && authSecret.endsWith('>'))
  ) {
    throw new Error(
      'BETTER_AUTH_SECRET must be a non-placeholder value of at least 32 characters in production.'
    );
  }

  for (const key of PRODUCTION_ORIGIN_KEYS) {
    const value = env[key]?.trim();
    if (!value) {
      throw new Error(`${key} must be set to an HTTPS origin in production.`);
    }

    let url: URL;
    try {
      url = new URL(value);
    } catch {
      throw new Error(`${key} must be set to an HTTPS origin in production.`);
    }

    if (url.protocol !== 'https:' || url.origin !== value) {
      throw new Error(`${key} must be a bare HTTPS origin without a path in production.`);
    }
  }
}
