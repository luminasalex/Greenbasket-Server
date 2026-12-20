import { createServer } from 'http';
import { connectToDatabase, closeDatabase } from './config/db.js';
import { app } from './app.js';

const PORT = Number(process.env.PORT) || 4000;

async function start() {
  try {
    const mongoUri = process.env.MONGODB_URI;
    if (!mongoUri || !/^mongodb(?:\+srv)?:\/\//.test(mongoUri)) {
      throw new Error(
        'MONGODB_URI must be set and start with mongodb:// or mongodb+srv://'
      );
    }

    await connectToDatabase(
      mongoUri,
      process.env.MONGODB_DB_NAME || 'greenbasket'
    );
    console.log('MongoDB connected successfully');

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
