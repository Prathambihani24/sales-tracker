import 'dotenv/config';
import { MongoClient } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
const email = z.email().refine(v => v.endsWith('@unque.me')).parse(process.argv[2]?.toLowerCase());
if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI required');
const client = await new MongoClient(process.env.MONGODB_URI).connect();
try {
  const users = client.db(process.env.MONGODB_DATABASE || 'unque_sales_tracker').collection<{ _id: string; email: string; role: string; active: boolean; name: string }>('users');
  await users.createIndex({ email: 1 }, { unique: true });
  // Existing roles are deliberately never elevated by rerunning this command.
  await users.updateOne({ email }, { $setOnInsert: { _id: randomUUID(), email, name: email.split('@')[0], role: 'admin', active: true } }, { upsert: true });
  console.log('Admin bootstrap complete; existing accounts were unchanged.');
} finally { await client.close(); }
