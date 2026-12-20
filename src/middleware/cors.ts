import cors from 'cors';

/**
 * Environment-based CORS configuration.
 *
 * Reads `CORS_ORIGIN` (default http://localhost:3000) and `NODE_ENV`.
 * Credentials are always enabled for cookie-based sessions.
 */
export function corsConfig() {
  const origin = process.env.CORS_ORIGIN || 'http://localhost:3000';
  const isDevelopment = process.env.NODE_ENV === 'development';

  return {
    origin: isDevelopment ? [origin] : origin,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  };
}

export const corsMiddleware = cors(corsConfig());
