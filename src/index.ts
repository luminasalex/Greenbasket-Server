import express from 'express';
import { createServer } from 'http';
import { connectToDatabase, closeDatabase, verifyConnection, getDatabase } from './config/db.js';
import { validateProductionEnvironment } from './config/productionEnvironment.js';
import { app } from './app.js';
import { createAuth, setAuthInstance, toNodeHandler } from './auth/better-auth.js';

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

    const server = createServer(app);

    // Better Auth handler must be mounted BEFORE express.json()
    app.use('/api/auth', toNodeHandler(authInstance));

    // Body parsing comes AFTER Better Auth handler
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));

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
