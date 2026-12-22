import process from 'node:process';
import { connectToDatabase, closeDatabase } from '../src/config/db.js';
import { getDb, INDEXES } from '../src/db/collections.js';

async function ensureIndexes(): Promise<void> {
  process.loadEnvFile();

  const uri = process.env.MONGODB_URI;
  if (!uri || !/^mongodb(?:\+srv)?:\/\//.test(uri)) {
    throw new Error('MONGODB_URI must be set and start with mongodb:// or mongodb+srv://');
  }

  const dbName = process.env.MONGODB_DB_NAME || 'greenbasket';
  await connectToDatabase(uri, dbName);

  try {
    const db = getDb();

    for (const [collectionName, specs] of Object.entries(INDEXES)) {
      const collection = db.collection(collectionName);
      for (const spec of specs) {
        const name = await collection.createIndex(spec.keys, spec.options);
        console.log(`Created index "${name}" on collection "${collectionName}"`);
      }
    }

    console.log('All indexes ensured.');
  } finally {
    await closeDatabase();
  }
}

ensureIndexes().catch((error) => {
  console.error('Failed to ensure indexes:', error);
  process.exit(1);
});