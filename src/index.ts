import { createServer } from 'http';
import { connectToDatabase, closeDatabase, verifyConnection } from './config/db.js';
import { app } from './app.js';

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

    const server = createServer(app);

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
