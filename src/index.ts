import { createServer } from 'http';
import { connectToDatabase, closeDatabase, verifyConnection, getDatabase } from './config/db.js';
import { validateProductionEnvironment } from './config/productionEnvironment.js';
import { createApp } from './app.js';
import { createAuth, setAuthInstance, toNodeHandler } from './auth/better-auth.js';
import { unpaidOrderExpiryService } from './services/unpaidOrderExpiryService.js';

const PORT = Number(process.env.PORT) || 4000;

async function start() {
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

    const app = createApp(toNodeHandler(authInstance));
    const server = createServer(app);
    let orderExpiryTimer: NodeJS.Timeout | null = null;
    let orderExpiryRun: Promise<void> | null = null;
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

    server.listen(PORT, () => {
      console.log(`GreenBasket server running on http://localhost:${PORT}`);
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
