import { createServer } from 'http';
import type { RequestHandler } from 'express';
import { connectToDatabase, closeDatabase, verifyConnection, getDatabase } from './config/db.js';
import { validateProductionEnvironment } from './config/productionEnvironment.js';
import { createApp } from './app.js';
import { createAuth, setAuthInstance, toNodeHandler } from './auth/better-auth.js';
import { unpaidOrderExpiryService } from './services/unpaidOrderExpiryService.js';

const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

const offlineAuthHandler: RequestHandler = (_req, res) => {
  res.status(503).json({
    success: false,
    error: 'Database unavailable',
    message: 'Authentication is temporarily unavailable while MongoDB is not connected.',
  });
};

async function start() {
  try {
    let authHandler: RequestHandler = offlineAuthHandler;
    let databaseReady = false;

    try {
      validateProductionEnvironment();

      const mongoUri = process.env.MONGODB_URI;
      if (!mongoUri || !/^mongodb(?:\+srv)?:\/\//.test(mongoUri)) {
        throw new Error('MONGODB_URI must be set and start with mongodb:// or mongodb+srv://');
      }

      const dbName = process.env.MONGODB_DB_NAME || 'greenbasket';
      await connectToDatabase(mongoUri, dbName);
      await verifyConnection();
      console.log(`MongoDB connected and verified (database: ${dbName})`);

      // Initialize Better Auth after MongoDB connection
      const authInstance = createAuth(getDatabase());
      setAuthInstance(authInstance);
      authHandler = toNodeHandler(authInstance);
      databaseReady = true;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      console.warn(
        `Starting without MongoDB connection (${reason}). Database-backed endpoints will return 503 until MONGODB_URI is configured.`
      );
    }

    const app = createApp(authHandler);
    const server = createServer(app);
    let orderExpiryTimer: NodeJS.Timeout | null = null;
    let orderExpiryRun: Promise<void> | null = null;

    if (databaseReady) {
      const runOrderExpiry = () => {
        if (orderExpiryRun) return;
        orderExpiryRun = unpaidOrderExpiryService
          .expireUnpaidOrders()
          .then((cancelledCount) => {
            if (cancelledCount > 0) {
              console.info(
                `Automatically cancelled ${cancelledCount} unpaid order(s) past the one-hour payment deadline`
              );
            }
          })
          .catch((error: unknown) => {
            console.error('Unpaid order expiry job failed', error);
          })
          .finally(() => {
            orderExpiryRun = null;
          });
      };
      runOrderExpiry();
      orderExpiryTimer = setInterval(runOrderExpiry, 60_000);
      orderExpiryTimer.unref();
    }

    server.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'EADDRINUSE') {
        console.error(
          `Port ${PORT} is already in use. Stop the process using it or set PORT in .env to another available port.`
        );
        process.exit(1);
      } else {
        console.error('HTTP server error:', error);
      }

      void closeDatabase().then(() => process.exit(1));
    });

    server.listen(PORT, HOST, () => {
      console.log(`GreenBasket server running on http://${HOST}:${PORT}`);
    });

    // Graceful shutdown
    const shutdown = async (signal: string) => {
      console.log(`Received ${signal}, shutting down gracefully...`);
      if (orderExpiryTimer) clearInterval(orderExpiryTimer);
      if (orderExpiryRun) await orderExpiryRun;
      await closeDatabase();
      server.close(() => {
        console.log('Server closed');
        process.exit(0);
      });
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (error) {
    console.error('Failed to start server:', error);
    process.exit(1);
  }
}

start();
