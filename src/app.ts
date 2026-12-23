import express, { type RequestHandler } from 'express';
import mongoSanitize from 'express-mongo-sanitize';
import { securityMiddleware } from './middleware/security.js';
import { corsMiddleware } from './middleware/cors.js';
import { requestLogger } from './middleware/logging.js';
import {
  connectToDatabase,
  getDatabase,
  isDatabaseConnected,
  verifyConnection,
} from './config/db.js';
import { validateProductionEnvironment } from './config/productionEnvironment.js';
import { createAuth, setAuthInstance, toNodeHandler } from './auth/better-auth.js';
import { errorHandler } from './middleware/errorHandler.js';
import storesRoutes from './routes/stores.js';
import categoriesRoutes from './routes/categories.js';
import productsRoutes from './routes/products.js';
import cartsRoutes from './routes/carts.js';
import ordersRoutes from './routes/orders.js';
import paymentsRoutes from './routes/payments.js';
import addressesRoutes from './routes/addresses.js';
import checkoutRoutes from './routes/checkout.js';
import customerRoutes from './routes/customer.js';
import dashboardRoutes from './routes/dashboard.js';
import adminRoutes from './routes/admin.js';
import managerRoutes from './routes/manager.js';
import aiRoutes from './routes/ai.js';
import bannersRoutes from './routes/banners.js';
import profileRoutes from './routes/profile.js';

export function createApp(authHandler: RequestHandler) {
  const app = express();

  // Security middleware
  app.use(securityMiddleware());
  app.use(corsMiddleware);

  // Logging
  app.use(requestLogger);

  // Health check
  app.get('/', (_req, res) => {
    res.json({ success: true, message: 'GreenBasket server is running' });
  });

  app.get('/api/health', async (_req, res) => {
    const databaseConnected = isDatabaseConnected();
    if (!databaseConnected) {
      res.status(503).json({
        success: false,
        message: 'Database connection is not established',
        database: 'disconnected',
      });
      return;
    }

    try {
      await verifyConnection();
      res.json({
        success: true,
        message: 'Server and database are healthy',
        database: 'connected',
      });
    } catch (error) {
      res.status(503).json({
        success: false,
        message: 'Database connection failed',
        database: 'disconnected',
        ...(process.env.NODE_ENV === 'development' && {
          error: error instanceof Error ? error.message : String(error),
        }),
      });
    }
  });

  // Better Auth must receive the untouched body before the application parsers.
  app.use('/api/auth', authHandler);
  app.use(express.json());
  app.use(express.urlencoded({ extended: true }));
  app.use(mongoSanitize());

  // API routes
  app.use('/api/stores', storesRoutes);
  app.use('/api/categories', categoriesRoutes);
  app.use('/api/products', productsRoutes);
  app.use('/api/banners', bannersRoutes);
  app.use('/api/carts', cartsRoutes);
  app.use('/api/orders', ordersRoutes);
  app.use('/api/payments', paymentsRoutes);
  app.use('/api/addresses', addressesRoutes);
  app.use('/api/checkout', checkoutRoutes);
  app.use('/api/customer', customerRoutes);
  app.use('/api/profile', profileRoutes);
  app.use('/api/dashboard', dashboardRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/manager', managerRoutes);
  app.use('/api/ai', aiRoutes);

  // Centralized error handler
  app.use(errorHandler);

  return app;
}

let serverlessAuthPromise: Promise<RequestHandler> | null = null;

function ensureServerlessInitialized(): Promise<RequestHandler> {
  if (!serverlessAuthPromise) {
    serverlessAuthPromise = (async () => {
      validateProductionEnvironment();

      const mongoUri = process.env.MONGODB_URI;
      if (!mongoUri || !/^mongodb(?:\+srv)?:\/\//.test(mongoUri)) {
        throw new Error('MONGODB_URI must be set and start with mongodb:// or mongodb+srv://');
      }

      await connectToDatabase(mongoUri, process.env.MONGODB_DB_NAME || 'greenbasket');
      await verifyConnection();

      const auth = createAuth(getDatabase());
      setAuthInstance(auth);
      return toNodeHandler(auth);
    })().catch((error: unknown) => {
      // Allow subsequent requests to retry after transient errors or fixed configuration.
      serverlessAuthPromise = null;
      throw error;
    });
  }

  return serverlessAuthPromise;
}

const lazyAuthHandler: RequestHandler = (req, res, next) => {
  void ensureServerlessInitialized()
    .then((authHandler) => authHandler(req, res, next))
    .catch(next);
};

// Default Express app export required by Vercel's Express runtime (src/app.ts).
const app = express();

app.use((req, res, next) => {
  if (req.path === '/') {
    next();
    return;
  }

  if (req.path === '/api/health') {
    void ensureServerlessInitialized()
      .then(() => next())
      .catch(() => next());
    return;
  }

  void ensureServerlessInitialized()
    .then(() => next())
    .catch((error: unknown) => {
      console.error('Serverless initialization failed:', error);
      res.status(503).json({
        success: false,
        error: 'Service unavailable',
        message:
          process.env.NODE_ENV === 'development' && error instanceof Error
            ? error.message
            : 'Unable to initialize server dependencies',
      });
    });
});

app.use(createApp(lazyAuthHandler));

export default app;
