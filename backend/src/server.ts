import 'dotenv/config';
import { MongoClient } from 'mongodb';
import { buildApp } from './app.js';
const uri = process.env.MONGODB_URI;
if (!uri) throw new Error('MONGODB_URI is required');
const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000 });
await client.connect();
const app = await buildApp(client.db(process.env.MONGODB_DATABASE || 'unque_sales_tracker'), {
  jwtSecret: process.env.JWT_SECRET || '', googleClientId: process.env.GOOGLE_CLIENT_ID || '', webOrigin: process.env.WEB_ORIGIN || '',
});
app.addHook('onClose', async () => { await client.close(); });
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, async () => { await app.close(); });
await app.listen({ port: Number(process.env.PORT || 3001), host: '0.0.0.0' });
