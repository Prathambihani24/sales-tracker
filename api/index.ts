import type { IncomingMessage, ServerResponse } from 'node:http';
import { configuration, runtimeApp } from '../backend/src/runtime.js';

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', 'https://tracker.invalid');
  // Vercel rewrite passes the original API suffix explicitly.
  const route = url.searchParams.get('_route');
  if (route !== null) { url.searchParams.delete('_route'); url.pathname = '/api/' + route; }
  req.url = url.pathname + url.search;
  res.setHeader('Cache-Control', 'no-store');
  const config = configuration();
  if (url.pathname === '/api/config') {
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(config)); return;
  }
  if (!config.ready) {
    res.statusCode = 503; res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'Company workspace setup is incomplete', missing: config.missing })); return;
  }
  try {
    const app = await runtimeApp();
    await new Promise<void>((resolve, reject) => {
      res.once('finish', resolve); res.once('close', resolve); res.once('error', reject);
      app.server.emit('request', req, res);
    });
  }
  catch { res.statusCode = 503; res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ error: 'Workspace database unavailable. Please retry.' })); }
}
