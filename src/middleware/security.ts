import helmet from 'helmet';

/**
 * Helmet/security middleware configuration for the API backend.
 *
 * Disables Content-Security-Policy and Cross-Origin-Embedder-Policy since
 * this is a JSON API (no HTML served). Keeps all other Helmet defaults.
 */
export function securityMiddleware() {
  return helmet({
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: false,
  });
}
