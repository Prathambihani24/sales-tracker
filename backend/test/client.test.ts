import { test } from 'node:test';
import assert from 'node:assert/strict';
// @ts-ignore Browser module is intentionally plain JS.
import { createApi } from '../../src/live-api.js';

test('browser client sends session token and JSON, expires session on 401', async () => {
  const calls: any[] = []; let expired = false;
  const client = createApi({ fetcher: async (url: string, options: any) => { calls.push({ url, options }); return new Response(JSON.stringify(calls.length === 1 ? { ok: true } : { error:'Session expired' }), { status: calls.length === 1 ? 200 : 401 }); }, onExpired: () => { expired = true; } });
  client.setToken('test-session');
  assert.deepEqual(await client.request('/visits/start','POST',{salonId:'test'}), {ok:true});
  assert.equal(calls[0].url, '/api/visits/start');
  assert.equal(calls[0].options.headers.Authorization, 'Bearer test-session');
  assert.equal(calls[0].options.body, JSON.stringify({salonId:'test'}));
  await assert.rejects(client.request('/me'), /Session expired/);
  assert.equal(expired, true);
  await assert.rejects(client.request('/me'));
  assert.equal(calls[2].options.headers.Authorization, undefined);
});
