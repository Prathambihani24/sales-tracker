import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildApp } from '../src/app.js';

test('unauthenticated access and active database role enforcement', async () => {
  // shortcut: these contract checks use a DB double; api.test.ts exercises real MongoDB.
  const db: any = { collection: () => ({ createIndex: async () => '', findOne: async ({ _id }: any) => _id === 'active-sales' ? { _id, role: 'sales', email: 'rep@unque.me' } : null }) };
  const app = await buildApp(db, { jwtSecret: 'test-secret-with-at-least-32-characters', googleClientId: 'test-client', webOrigin: 'http://localhost:5173' });
  try {
    for (const url of ['/api/me', '/api/dashboard/me', '/api/team', '/api/salons', '/api/attendance', '/api/visits', '/api/follow-ups', '/api/dashboard/company']) {
      assert.equal((await app.inject({ method: 'GET', url })).statusCode, 401, url);
    }
    const headers = { authorization: 'Bearer ' + app.jwt.sign({ sub: 'active-sales', role: 'admin' }) };
    assert.equal((await app.inject({ method: 'GET', url: '/api/team', headers })).statusCode, 403, 'database role overrides token role');
    assert.equal((await app.inject({ method: 'GET', url: '/api/me', headers })).json().role, 'sales');
    const inactive = { authorization: 'Bearer ' + app.jwt.sign({ sub: 'disabled' }) };
    assert.equal((await app.inject({ method: 'GET', url: '/api/me', headers: inactive })).statusCode, 401);
    assert.equal((await app.inject({ method: 'POST', url: '/api/auth/google', payload: {} })).statusCode, 400);
    assert.equal((await app.inject({ method: 'POST', url: '/api/visits/start', headers, payload: { salonId: 'invalid' } })).statusCode, 400);
  } finally { await app.close(); }
});

