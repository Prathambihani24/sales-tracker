import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { buildApp } from '../src/app.js';

test('MongoDB persistence, role boundaries, visit lifecycle and attendance guards', async () => {
  const mongod = await MongoMemoryServer.create();
  const client = await new MongoClient(mongod.getUri()).connect();
  const db = client.db('tracker_test');
  const app = await buildApp(db, { jwtSecret: 'test-only-secret-with-more-than-32-characters', googleClientId: 'test-client', webOrigin: 'http://localhost:5173' });
  try {
    const adminId = randomUUID(), repId = randomUUID(), otherId = randomUUID();
    await db.collection('users').insertMany([
      { _id: adminId as any, email: 'admin@unque.me', role: 'admin', active: true },
      { _id: repId as any, email: 'rep@unque.me', role: 'sales', active: true },
      { _id: otherId as any, email: 'other@unque.me', role: 'sales', active: true },
    ]);
    const token = (sub: string) => ({ authorization: 'Bearer ' + app.jwt.sign({ sub }) });
    const admin = token(adminId), rep = token(repId), other = token(otherId);
    const call = (method: any, url: string, headers: any, payload?: any) => app.inject({ method, url, headers, ...(payload ? { payload } : {}) });
    assert.equal((await call('GET', '/api/me', {})).statusCode, 401);
    assert.equal((await call('GET', '/api/team', rep)).statusCode, 403);
    assert.equal((await call('POST', '/api/team', admin, { email: 'outside@gmail.com', name: 'Outside', role: 'admin' })).statusCode, 400);
    const salon = (await call('POST', '/api/salons', admin, { name: 'Test Salon', city: 'Pune', area: 'Baner', assignedTo: repId })).json();
    assert.ok(salon._id);
    assert.equal((await call('GET', '/api/salons', other)).json().length, 0);
    assert.equal((await call('POST', '/api/visits/start', rep, { salonId: salon._id })).statusCode, 409);
    const shift = (await call('POST', '/api/attendance/start', rep, {})).json();
    assert.ok(shift._id);
    assert.equal((await call('POST', '/api/attendance/start', rep, {})).statusCode, 409);
    assert.equal((await call('POST', '/api/visits/start', other, { salonId: salon._id })).statusCode, 404);
    const visit = (await call('POST', '/api/visits/start', rep, { salonId: salon._id })).json();
    assert.ok(visit._id);
    assert.equal((await call('POST', '/api/visits/start', rep, { salonId: salon._id })).statusCode, 409);
    assert.equal((await call('POST', `/api/attendance/${shift._id}/end`, rep)).statusCode, 409);
    assert.equal((await call('PATCH', `/api/visits/${visit._id}/stage`, rep, { stage: 'entering' })).statusCode, 409);
    assert.equal((await call('PATCH', `/api/visits/${visit._id}/stage`, rep, { stage: 'pre-planning', rating: 6 })).statusCode, 400);
    assert.equal((await call('PATCH', `/api/visits/${visit._id}/stage`, rep, { stage: 'pre-planning', rating: 4.5 })).statusCode, 200);
    assert.equal((await call('PATCH', `/api/visits/${visit._id}/stage`, rep, { stage: 'entering' })).statusCode, 200);
    const wrap = { outcome: 'Demo booked', contactRole: 'Owner', decisionMaker: 'Present and attentive', leadTemperature: 'Hot' };
    assert.equal((await call('POST', `/api/visits/${visit._id}/end`, rep, wrap)).statusCode, 400);
    const completed = { ...wrap, nextAction: 'Show demo', dueAt: '2026-12-01T05:00:00Z', purpose: 'Demo' };
    assert.equal((await call('POST', `/api/visits/${visit._id}/end`, rep, completed)).statusCode, 200);
    assert.equal((await call('POST', `/api/visits/${visit._id}/end`, rep, completed)).statusCode, 409);
    assert.equal((await call('GET', '/api/follow-ups', rep)).json().length, 1);
    assert.equal((await call('GET', '/api/follow-ups', other)).json().length, 0);
    assert.equal((await call('GET', '/api/dashboard/company', admin)).json().completedVisits, 1);
    assert.equal((await call('POST', `/api/attendance/${shift._id}/break`, rep)).statusCode, 200);
    assert.equal((await call('POST', '/api/visits/start', rep, { salonId: salon._id })).statusCode, 409);
    assert.equal((await call('POST', `/api/attendance/${shift._id}/resume`, rep)).statusCode, 200);
    assert.equal((await call('POST', `/api/attendance/${shift._id}/end`, rep)).statusCode, 200);
    assert.equal(await db.collection('visits').countDocuments(), 1);
    await db.collection('users').updateOne({ _id: repId as any }, { $set: { active: false } });
    assert.equal((await call('GET', '/api/me', rep)).statusCode, 401);
  } finally { await app.close(); await client.close(); await mongod.stop(); }
});
