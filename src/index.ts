import express from 'express';
import { createServer } from 'http';
import { connectToDatabase, closeDatabase, verifyConnection, getDatabase } from './config/db.js';
import { app } from './app.js';
import { createAuth, toNodeHandler } from './auth/better-auth.js';

const PORT = Number(process.env.PORT) || 4000;

async function start() {
  try {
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
    console.log('Auth handler type:', typeof authInstance.handler);

    const server = createServer(app);

    // Debug wrapper for Better Auth handler
    app.use('/api/auth', (req, res, next) => {
      console.log(`Auth: ${req.method} ${req.originalUrl} baseUrl=${req.baseUrl} url=${req.url}`);
      toNodeHandler(authInstance)(req, res).catch((err: unknown) => {
        console.error('Auth handler error:', err);
        next(err);
      });
    });

    // Body parsing comes AFTER Better Auth handler
    app.use(express.json());
    app.use(express.urlencoded({ extended: true }));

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
