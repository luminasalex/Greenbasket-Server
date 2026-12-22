import { MongoClient, Db } from 'mongodb';

let client: MongoClient | null = null;
let db: Db | null = null;

/**
 * Establish (or reuse) a connection to MongoDB and return the database instance.
 *
 * @param uri - MongoDB connection string (MONGODB_URI)
 * @param dbName - Target database name (MONGODB_DB_NAME)
 */
export async function connectToDatabase(uri: string, dbName: string): Promise<Db> {
  if (!client) {
    client = new MongoClient(uri);
    try {
      await client.connect();
    } catch (error) {
      // A failed connect leaves the client unusable; reset so a retry can create a fresh client.
      client = null;
      const message = error instanceof Error ? error.message : String(error);
      throw new Error(`MongoDB connection failed: ${message}`);
    }
  }
  if (!db) {
    db = client.db(dbName);
  }
  return db;
}

/**
 * Return the connected database instance.
 * @throws {Error} if the database has not been connected yet.
 */
export function getDatabase(): Db {
  if (!db) {
    throw new Error('Database not connected. Call connectToDatabase() first.');
  }
  return db;
}

/**
 * Return the MongoClient instance (for session creation in services).
 * Returns null if not connected.
 */
export function getMongoClient(): MongoClient | null {
  return client;
}

/**
 * Minimal connection verification: ping the database to confirm connectivity.
 */
export async function verifyConnection(): Promise<void> {
  const database = getDatabase();
  await database.admin().ping();
}

/**
 * Check whether a database connection is currently established.
 */
export function isDatabaseConnected(): boolean {
  return client != null && db != null;
}

/**
 * Close the MongoClient and reset connection state. Used for graceful shutdown.
 */
export async function closeDatabase(): Promise<void> {
  if (client) {
    try {
      await client.close();
    } catch (error) {
      console.error('Error closing MongoDB client:', error);
    } finally {
      client = null;
      db = null;
    }
  }
}
