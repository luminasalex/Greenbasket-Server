import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import morgan from 'morgan';
import mongoSanitize from 'express-mongo-sanitize';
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

app.get('/api/health', (_req, res) => {
  res.json({ success: true, message: 'Server is healthy' });
});

// Centralized error handler
app.use(errorHandler);
