import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoSanitize from 'express-mongo-sanitize';
import { isDatabaseConnected, verifyConnection } from './config/db.js';
import { errorHandler } from './middleware/errorHandler.js';

export const app = express();

// Security middleware
app.use(helmet());
app.use(
  cors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
    credentials: true,
  })
);
app.use(mongoSanitize());

// Body parsing
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Logging
app.use(morgan('dev'));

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

// Centralized error handler
app.use(errorHandler);
