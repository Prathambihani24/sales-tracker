import { MongoClient } from 'mongodb';
import { buildApp } from './app.js';

export const requiredKeys = ['MONGODB_URI', 'GOOGLE_CLIENT_ID', 'JWT_SECRET', 'WEB_ORIGIN'] as const;
let pending: ReturnType<typeof buildApp> | undefined;
export function configuration(env: NodeJS.ProcessEnv = process.env) {
  const missing = requiredKeys.filter(key => !env[key]);
  return { ready: missing.length === 0, missing, googleClientId: env.GOOGLE_CLIENT_ID || '' };
}
export function runtimeApp() {
  if (!pending) pending = (async () => {
    const client = new MongoClient(process.env.MONGODB_URI!, { serverSelectionTimeoutMS: 8000 });
    try {
      await client.connect();
      const app = await buildApp(client.db(process.env.MONGODB_DATABASE || 'unque_sales_tracker'), {
        jwtSecret: process.env.JWT_SECRET!, googleClientId: process.env.GOOGLE_CLIENT_ID!, webOrigin: process.env.WEB_ORIGIN!,
      });
      app.addHook('onClose', async () => { await client.close(); });
      await app.ready(); return app;
    } catch (error) { await client.close(); pending = undefined; throw error; }
  })();
  return pending;
}
