import Fastify from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { OAuth2Client } from 'google-auth-library';
import { Db, type ClientSession } from 'mongodb';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { registerCampaigns } from './campaigns.js';

type Identity = { sub: string; email: string; role: 'admin' | 'sales' };
type RecordDoc = { _id: string; [key: string]: any };
type Config = { jwtSecret: string; googleClientId: string; webOrigin: string };
const id = z.string().uuid();
const text = z.string().trim().min(1).max(1000);
const location = z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().nonnegative() }).strict().optional();
const outcomes = ['Salon closed', 'Too busy to approach', 'Decision-maker unavailable', 'Spoke to decision-maker', 'Demo booked', 'Needs time', 'Not interested'] as const;
const needsAction = new Set(['Too busy to approach', 'Decision-maker unavailable', 'Spoke to decision-maker', 'Demo booked', 'Needs time']);
const now = () => new Date().toISOString();
const fail = (statusCode: number, message: string): never => { throw Object.assign(new Error(message), { statusCode }); };

export async function buildApp(db: Db, config: Config) {
  if (config.jwtSecret.length < 32 || !config.googleClientId || !config.webOrigin) throw new Error('JWT secret, Google client ID and web origin must be configured');
  const app = Fastify({ logger: false, bodyLimit: 128 * 1024 });
  await app.register(cors, { origin: config.webOrigin });
  await app.register(jwt, { secret: config.jwtSecret, sign: { expiresIn: '1h', iss: 'unque-sales-tracker', aud: 'unque-sales-tracker' }, verify: { allowedIss: 'unque-sales-tracker', allowedAud: 'unque-sales-tracker' } });
  await app.register(rateLimit, { max: 100, timeWindow: '1 minute' });
  const users = db.collection<RecordDoc>('users');
  const salons = db.collection<RecordDoc>('salons');
  const shifts = db.collection<RecordDoc>('shifts');
  const visits = db.collection<RecordDoc>('visits');
  // Shared writes serialize cross-document checks across requests and server instances.
  async function activityTransaction<T>(userId: string | null, salonId: string | null, work: (session: ClientSession) => Promise<T>): Promise<T> {
    const session = db.client.startSession();
    try {
      return await session.withTransaction(async () => {
        if (userId) await users.updateOne({ _id: userId }, { $inc: { activityRevision: 1 } }, { session });
        if (salonId) await salons.updateOne({ _id: salonId }, { $inc: { activityRevision: 1 } }, { session });
        return work(session);
      });
    } finally { await session.endSession(); }
  }
  await Promise.all([
    users.createIndex({ email: 1 }, { unique: true }),
    salons.createIndex({ name: 1, city: 1, area: 1 }, { unique: true }),
    shifts.createIndex({ userId: 1 }, { unique: true, partialFilterExpression: { status: 'open' } }),
    visits.createIndex({ userId: 1 }, { unique: true, partialFilterExpression: { status: 'open' } }),
    visits.createIndex({ salonId: 1, start: -1 }), visits.createIndex({ userId: 1, followupStatus: 1, dueAt: 1 }),
  ]);
  app.setErrorHandler((error: any, _req, reply) => {
    if (error instanceof z.ZodError) return reply.code(400).send({ error: 'Invalid request', details: error.issues });
    if (error.code === 11000) return reply.code(409).send({ error: 'Record already exists or an activity is already open' });
    const status = error.statusCode || 500;
    return reply.code(status).send({ error: status >= 500 ? 'Server error' : error.message });
  });
  const identity = async (req: any): Promise<Identity> => {
    await req.jwtVerify();
    const user = await users.findOne({ _id: req.user.sub, active: true });
    if (!user) fail(401, 'Account inactive');
    return { sub: user!._id, email: user!.email, role: user!.role };
  };
  const admin = async (req: any) => { const u = await identity(req); if (u.role !== 'admin') fail(403, 'Admin required'); return u; };
  const salonFor = async (salonId: string, u: Identity, session?: ClientSession) => {
    const s = await salons.findOne({ _id: salonId, ...(u.role === 'admin' ? {} : { assignedTo: u.sub }) }, { session });
    if (!s) fail(404, 'Salon not found');
    return s!;
  };
  app.get('/health', async () => { await db.command({ ping: 1 }); return { status: 'ok' }; });
  app.post('/api/auth/google', { config: { rateLimit: { max: 10, timeWindow: '1 minute' } } }, async (req, reply) => {
    const { credential } = z.object({ credential: z.string().min(1).max(10000) }).strict().parse(req.body);
    let payload;
    try { payload = (await new OAuth2Client(config.googleClientId).verifyIdToken({ idToken: credential, audience: config.googleClientId })).getPayload(); }
    catch { fail(401, 'Invalid Google credential'); }
    if (!payload?.email_verified || !payload.email?.toLowerCase().endsWith('@unque.me') || payload.hd !== 'unque.me') fail(403, 'Verified UnQue Workspace account required');
    const email = payload!.email!.toLowerCase();
    const u = await users.findOne({ email, active: true });
    if (!u) fail(403, 'Ask your administrator to enable your account');
    reply.header('Cache-Control', 'no-store');
    return { token: app.jwt.sign({ sub: u!._id, email, role: u!.role }), user: { id: u!._id, email, name: u!.name, role: u!.role } };
  });
  app.get('/api/me', async req => identity(req));
  app.get('/api/dashboard/me', async req => {
    const u = await identity(req);
    const userId = u.sub;
    const time = now();
    const [assignedSalons, completedVisits, pendingFollowups, overdueFollowups, activeShift, activeVisit] = await Promise.all([
      salons.countDocuments({ assignedTo: userId }), visits.countDocuments({ userId, status: 'closed' }),
      visits.countDocuments({ userId, followupStatus: 'pending' }),
      visits.countDocuments({ userId, followupStatus: 'pending', dueAt: { $lt: time } }),
      shifts.findOne({ userId, status: 'open' }), visits.findOne({ userId, status: 'open' }),
    ]);
    return { assignedSalons, completedVisits, pendingFollowups, overdueFollowups, activeShift, activeVisit };
  });
  app.get('/api/team', async req => { await admin(req); return users.find({}, { projection: { _id: 1, email: 1, name: 1, role: 1, active: 1 } }).limit(200).toArray(); });
  app.post('/api/team', async req => {
    await admin(req);
    const data = z.object({ email: z.email().refine(v => v.endsWith('@unque.me')), name: text, role: z.enum(['admin', 'sales']) }).strict().parse(req.body);
    const record = { _id: randomUUID(), ...data, active: true, createdAt: now() };
    await users.insertOne(record); return record;
  });
  app.get('/api/salons', async req => { const u = await identity(req); return salons.find(u.role === 'admin' ? {} : { assignedTo: u.sub }).limit(200).toArray(); });
  app.get('/api/salons/:id', async req => {
    const u = await identity(req); const salonId = id.parse((req.params as any).id);
    const salon = await salonFor(salonId, u);
    // Assigned associates receive company history, including earlier associates' visits.
    const history = await visits.find({ salonId }).sort({ start: -1 }).limit(200).toArray();
    return { salon, visits: history };
  });
  app.patch('/api/salons/:id/profile', async req => {
    const u = await identity(req); const salonId = id.parse((req.params as any).id);
    await salonFor(salonId, u);
    // Full profile replacement: null means unknown, never an invented zero.
    const profile = z.object({ chairs: z.number().int().min(0).max(1000).nullable(), rating: z.number().min(0).max(5).nullable(), reviews: z.number().int().nonnegative().nullable(), software: z.string().trim().max(200).nullable() }).strict().parse(req.body);
    const icp = profile.chairs === null || profile.rating === null || profile.reviews === null
      ? 'Needs profiling'
      : profile.chairs >= 3 && profile.rating >= 3.5 && profile.reviews >= 100 ? 'Qualified ICP' : 'Outside criteria';
    const result = await salons.updateOne({ _id: salonId, ...(u.role === 'admin' ? {} : { assignedTo: u.sub }) }, { $set: { profile, icp, profileUpdatedAt: now(), profileUpdatedBy: u.sub } });
    if (!result.matchedCount) fail(409, 'Assignment changed; reload');
    return { profile, icp };
  });
  app.post('/api/salons', async req => {
    const u = await admin(req);
    const data = z.object({ name: text, city: text, area: text, assignedTo: id }).strict().parse(req.body);
    if (!await users.findOne({ _id: data.assignedTo, active: true })) fail(400, 'Assignee not active');
    const record = { _id: randomUUID(), ...data, icp: 'Needs profiling', createdAt: now(), createdBy: u.sub, assignments: [{ userId: data.assignedTo, by: u.sub, at: now() }] };
    await salons.insertOne(record); return record;
  });
  app.patch('/api/salons/:id/assignment', async req => {
    const u = await admin(req); const salonId = id.parse((req.params as any).id);
    const { assignedTo } = z.object({ assignedTo: id }).strict().parse(req.body);
    if (!await users.findOne({ _id: assignedTo, active: true })) fail(400, 'Assignee not active');
    return activityTransaction(null, salonId, async session => {
    // Resolve open visits before handing the salon to another associate.
    if (await visits.findOne({ salonId, status: 'open' }, { session })) fail(409, 'Salon has an active visit');
    const result = await salons.updateOne({ _id: salonId }, { $set: { assignedTo }, $push: { assignments: { userId: assignedTo, by: u.sub, at: now() } } } as any, { session });
    if (!result.matchedCount) fail(404, 'Salon not found'); return { ok: true };
    });
  });
  app.get('/api/attendance', async req => { const u = await identity(req); return shifts.find(u.role === 'admin' ? {} : { userId: u.sub }).sort({ start: -1 }).limit(200).toArray(); });
  app.post('/api/attendance/start', async req => {
    const u = await identity(req); const data = z.object({ location }).strict().parse(req.body || {});
    const record = { _id: randomUUID(), userId: u.sub, status: 'open', mode: 'working', start: now(), breaks: [], revision: 0, ...data };
    await shifts.insertOne(record); return record;
  });
  app.post('/api/attendance/:id/:action', async req => {
    const u = await identity(req); const p = z.object({ id, action: z.enum(['break', 'resume', 'end']) }).parse(req.params);
    return activityTransaction(u.sub, null, async session => {
    const shift = await shifts.findOne({ _id: p.id, userId: u.sub, status: 'open' }, { session });
    if (!shift) fail(404, 'Open shift not found');
    if (await visits.findOne({ userId: u.sub, status: 'open' }, { session })) fail(409, 'Finish active visit first');
    const time = now();
    if (p.action === 'break' && shift!.mode !== 'working' || p.action === 'resume' && shift!.mode !== 'break') fail(409, 'Invalid break transition');
    const breaks = [...shift!.breaks];
    if (p.action === 'break') breaks.push({ start: time });
    else if (shift!.mode === 'break') breaks[breaks.length - 1] = { ...breaks.at(-1), end: time };
    const result = await shifts.updateOne({ _id: p.id, status: 'open', mode: shift!.mode, revision: shift!.revision ?? { $exists: false } }, { $inc: { revision: 1 }, $set: { breaks, mode: p.action === 'break' ? 'break' : 'working', ...(p.action === 'end' ? { status: 'closed', end: time } : {}) } }, { session });
    if (!result.matchedCount) fail(409, 'Shift changed; reload'); return { ok: true };
    });
  });
  app.get('/api/visits', async req => { const u = await identity(req); return visits.find(u.role === 'admin' ? {} : { userId: u.sub }).sort({ start: -1 }).limit(200).toArray(); });
  app.post('/api/visits/start', async req => {
    const u = await identity(req); const data = z.object({ salonId: id, location }).strict().parse(req.body);
    return activityTransaction(u.sub, data.salonId, async session => {
    await salonFor(data.salonId, u, session);
    if (!await shifts.findOne({ userId: u.sub, status: 'open', mode: 'working' }, { session })) fail(409, 'Clock in and resume work first');
    const record = { _id: randomUUID(), ...data, userId: u.sub, status: 'open', stage: 'travelling', start: now() };
    await visits.insertOne(record, { session }); return record;
    });
  });
  app.patch('/api/visits/:id/stage', async req => {
    const u = await identity(req); const visitId = id.parse((req.params as any).id);
    const data = z.object({ stage: z.enum(['pre-planning', 'entering']), observation: z.string().max(4000).optional(), rating: z.number().min(0).max(5).optional(), reviews: z.number().int().nonnegative().optional(), rush: z.enum(['Quiet', 'Moderate', 'Very busy']).optional() }).strict().parse(req.body);
    const from = data.stage === 'pre-planning' ? 'travelling' : 'pre-planning';
    const result = await visits.updateOne({ _id: visitId, userId: u.sub, status: 'open', stage: from }, { $set: { ...data, [data.stage === 'pre-planning' ? 'arrivedAt' : 'enteredAt']: now() } });
    if (!result.matchedCount) fail(409, 'Visit missing or invalid stage transition'); return { ok: true };
  });
  app.post('/api/visits/:id/end', async req => {
    const u = await identity(req); const visitId = id.parse((req.params as any).id);
    const data = z.object({ outcome: z.enum(outcomes), contactName: z.string().max(200).optional(), contactRole: z.enum(['Unknown', 'Receptionist', 'Manager', 'Owner', 'Stylist', 'Other']), decisionMaker: z.enum(['Not known', 'Present and attentive', 'Present but busy', 'Not present', 'Called away']), leadTemperature: z.enum(['Not rated', 'Hot', 'Warm', 'Cold']), note: z.string().max(8000).optional(), nextAction: text.optional(), dueAt: z.iso.datetime().optional(), purpose: z.enum(['Decision-maker discussion', 'Demo', 'Trial', 'Training', 'Payment follow-up', 'Revisit', 'Call follow-up']).optional() }).strict().parse(req.body);
    if ((needsAction.has(data.outcome) || data.nextAction || data.dueAt || data.purpose) && (!data.nextAction || !data.dueAt || !data.purpose)) fail(400, 'Next action, date and purpose required');
    // Follow-up is embedded in the same atomic visit write, so a failed second write cannot lose it.
    const result = await visits.updateOne({ _id: visitId, userId: u.sub, status: 'open' }, { $set: { ...data, status: 'closed', end: now(), followupStatus: data.nextAction ? 'pending' : null } });
    if (!result.matchedCount) fail(409, 'Visit already finished or not found'); return { ok: true };
  });
  app.get('/api/follow-ups', async req => { const u = await identity(req); return visits.find({ ...(u.role === 'admin' ? {} : { userId: u.sub }), followupStatus: 'pending' }).sort({ dueAt: 1 }).limit(200).toArray(); });
  app.patch('/api/follow-ups/:id', async req => {
    const u = await identity(req); const visitId = id.parse((req.params as any).id);
    const data = z.object({ status: z.enum(['completed', 'cancelled']), note: text }).strict().parse(req.body);
    const result = await visits.updateOne({ _id: visitId, ...(u.role === 'admin' ? {} : { userId: u.sub }), followupStatus: 'pending' }, { $set: { followupStatus: data.status, followupNote: data.note, followupClosedAt: now() } });
    if (!result.matchedCount) fail(404, 'Pending follow-up not found'); return { ok: true };
  });
  app.get('/api/dashboard/company', async req => {
    await admin(req);
    const [total, qualified, outside, activeAssociates, onDuty, completedVisits, pendingFollowups] = await Promise.all([
      salons.countDocuments(), salons.countDocuments({ icp: 'Qualified ICP' }), salons.countDocuments({ icp: 'Outside criteria' }),
      users.countDocuments({ active: true, role: 'sales' }), shifts.countDocuments({ status: 'open' }),
      visits.countDocuments({ status: 'closed' }), visits.countDocuments({ followupStatus: 'pending' }),
    ]);
    return { salons: total, icp: { qualified, outside, needsProfiling: total - qualified - outside }, activeAssociates, onDuty, completedVisits, pendingFollowups };
  });
  await registerCampaigns(app, db, identity);
  return app;
}

