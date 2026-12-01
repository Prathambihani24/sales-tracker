import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import { buildApp } from '../src/app.js';

test('MongoDB persistence, role boundaries, visit lifecycle and attendance guards', async () => {
  const mongod = await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ args: ['--nounixsocket'] }] });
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
    const profile = { chairs: 3, rating: 3.5, reviews: 100, software: null };
    assert.equal((await call('PATCH', `/api/salons/${salon._id}/profile`, other, profile)).statusCode, 404);
    assert.equal((await call('GET', `/api/salons/${salon._id}`, other)).statusCode, 404);
    assert.equal((await call('PATCH', `/api/salons/${salon._id}/profile`, rep, { ...profile, rating: 6 })).statusCode, 400);
    assert.equal((await call('PATCH', `/api/salons/${salon._id}/profile`, rep, profile)).json().icp, 'Qualified ICP');
    assert.deepEqual((await call('GET', '/api/dashboard/company', admin)).json().icp, { qualified: 1, outside: 0, needsProfiling: 0 });
    assert.equal((await call('PATCH', `/api/salons/${salon._id}/profile`, rep, { ...profile, chairs: 2 })).json().icp, 'Outside criteria');
    assert.equal((await call('PATCH', `/api/salons/${salon._id}/profile`, rep, { ...profile, chairs: null })).json().icp, 'Needs profiling');
    assert.deepEqual((await call('GET', '/api/dashboard/company', admin)).json().icp, { qualified: 0, outside: 0, needsProfiling: 1 });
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
    const mine = (await call('GET', '/api/dashboard/me', rep)).json();
    assert.equal(mine.assignedSalons, 1);
    assert.equal(mine.completedVisits, 1);
    assert.equal(mine.pendingFollowups, 1);
    assert.equal(mine.activeShift._id, shift._id);
    assert.equal(mine.activeVisit, null);
    assert.equal((await call('GET', '/api/dashboard/me', other)).json().completedVisits, 0);
    const racingBreaks = await Promise.all([
      call('POST', `/api/attendance/${shift._id}/break`, rep),
      call('POST', `/api/attendance/${shift._id}/break`, rep),
    ]);
    assert.deepEqual(racingBreaks.map(r => r.statusCode).sort(), [200, 409]);
    assert.equal((await call('GET', '/api/attendance', rep)).json()[0].breaks.length, 1);
    assert.equal((await call('POST', '/api/visits/start', rep, { salonId: salon._id })).statusCode, 409);
    assert.equal((await call('POST', `/api/attendance/${shift._id}/resume`, rep)).statusCode, 200);
    assert.equal((await call('POST', `/api/attendance/${shift._id}/end`, rep)).statusCode, 200);
    assert.equal((await call('GET', '/api/dashboard/me', rep)).json().activeShift, null);
    assert.equal(await db.collection('visits').countDocuments(), 1);
    assert.equal((await call('PATCH', `/api/salons/${salon._id}/assignment`, admin, { assignedTo: otherId })).statusCode, 200);
    assert.equal((await call('GET', `/api/salons/${salon._id}`, rep)).statusCode, 404);
    const inherited = (await call('GET', `/api/salons/${salon._id}`, other)).json();
    assert.equal(inherited.visits.length, 1);
    assert.equal(inherited.visits[0].userId, repId);
    assert.equal(inherited.salon.assignments.length, 2);
    for (let attempt = 0; attempt < 4; attempt++) {
      const concurrentShift = (await call('POST', '/api/attendance/start', other, {})).json();
      const [start, end] = await Promise.all([
        call('POST', '/api/visits/start', other, { salonId: salon._id }),
        call('POST', `/api/attendance/${concurrentShift._id}/end`, other),
      ]);
      assert.deepEqual([start.statusCode, end.statusCode].sort(), [200, 409]);
      const live = await db.collection('visits').findOne({ userId: otherId, status: 'open' });
      if (live) {
        assert.ok(await db.collection('shifts').findOne({ userId: otherId, status: 'open', mode: 'working' }));
        assert.equal((await call('PATCH', `/api/salons/${salon._id}/assignment`, admin, { assignedTo: repId })).statusCode, 409);
        await call('POST', `/api/visits/${live._id}/end`, other, { outcome:'Salon closed', contactRole:'Unknown', decisionMaker:'Not known', leadTemperature:'Not rated' });
        assert.equal((await call('POST', `/api/attendance/${concurrentShift._id}/end`, other)).statusCode, 200);
      }
    }
    await db.collection('users').updateOne({ _id: repId as any }, { $set: { active: false } });
    assert.equal((await call('GET', '/api/me', rep)).statusCode, 401);
  } finally { await app.close(); await client.close(); await mongod.stop(); }
});

