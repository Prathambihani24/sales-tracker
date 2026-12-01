import { test } from 'node:test';
import assert from 'node:assert/strict';
import handler from '../../api/index.js';
import { configuration } from '../src/runtime.js';

test('public configuration exposes no secrets and missing setup blocks data API', async () => {
  const backup = { ...process.env };
  try {
    for (const k of ['MONGODB_URI','GOOGLE_CLIENT_ID','JWT_SECRET','WEB_ORIGIN']) delete process.env[k];
    assert.equal(configuration().ready, false);
    assert.equal(configuration().missing.length, 4);
    const response = () => ({ statusCode: 200, headers: {} as any, body: '', setHeader(k: string,v: string) { this.headers[k] = v; }, end(body: string) { this.body = body; } });
    const config = response();
    await handler({ url: '/api?_route=config' } as any, config as any);
    assert.equal(config.statusCode, 200);
    assert.equal(JSON.parse(config.body).ready, false);
    const data = response();
    await handler({ url: '/api?_route=salons' } as any, data as any);
    assert.equal(data.statusCode, 503);
    const publicConfig = configuration({ MONGODB_URI:'secret-uri', GOOGLE_CLIENT_ID:'public-client', JWT_SECRET:'private-signing-secret', WEB_ORIGIN:'https://example.com' });
    assert.equal(publicConfig.ready, true);
    assert.equal(JSON.stringify(publicConfig).includes('secret'), false);
  } finally { for (const key of Object.keys(process.env)) if (!(key in backup)) delete process.env[key]; Object.assign(process.env, backup); }
});
