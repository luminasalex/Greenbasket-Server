import type { IncomingMessage, ServerResponse } from 'node:http';
import { createApp } from '../src/app.js';
import { toNodeHandler, createAuth, setAuthInstance } from '../src/auth/better-auth.js';
import { validateProductionEnvironment } from '../src/config/productionEnvironment.js';
import { connectToDatabase, getDatabase, verifyConnection } from '../src/config/db.js';

let appPromise: Promise<(req: IncomingMessage, res: ServerResponse) => void> | null = null;

async function getApp(): Promise<(req: IncomingMessage, res: ServerResponse) => void> {
  if (!appPromise) {
    appPromise = (async () => {
      validateProductionEnvironment();

      const mongoUri = process.env.MONGODB_URI;
      if (!mongoUri || !/^mongodb(?:\+srv)?:\/\//.test(mongoUri)) {
        throw new Error('MONGODB_URI must be set and start with mongodb:// or mongodb+srv://');
      }

      await connectToDatabase(mongoUri, process.env.MONGODB_DB_NAME || 'greenbasket');
      await verifyConnection();

      const auth = createAuth(getDatabase());
      setAuthInstance(auth);
      return createApp(toNodeHandler(auth));
    })();
  }
  return appPromise;
}

export default async function handler(
  request: IncomingMessage,
  response: ServerResponse
): Promise<void> {
  const app = await getApp();
  app(request, response);
}
