import express, { type RequestHandler } from 'express';
import mongoSanitize from 'express-mongo-sanitize';
import { securityMiddleware } from './middleware/security.js';
import { corsMiddleware } from './middleware/cors.js';
import { requestLogger } from './middleware/logging.js';
import { isDatabaseConnected, verifyConnection } from './config/db.js';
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
    try {
      if (databaseConnected) {
        await verifyConnection();
      }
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
