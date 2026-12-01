import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { Db } from 'mongodb';
import { z } from 'zod';

const id = z.uuid();
const short = z.string().trim().min(1).max(200);
const optional = z.string().trim().max(200).default('');
const money = z.number().int().min(0).max(100000000000);
const lead = z.object({
  name: short, email: z.union([z.email(), z.literal('')]).default(''), phone: optional,
  city: optional, role: optional, platform: z.enum(['Instagram', 'Facebook']),
  wantsDemo: z.enum(['Yes','No','Unknown']).default('Unknown'),
}).refine(row => !!(row.email || row.phone), 'Email or phone required');
const statuses = ['New','Hot','Cold','Pipeline','Converted'] as const;
const now = () => new Date().toISOString();
const fail = (statusCode: number, message: string): never => {
  throw Object.assign(new Error(message), { statusCode });
};
type User = { sub: string; role: 'admin' | 'sales' };
type Demo = { id: string; when: string; url: string; hostId: string; status: 'Scheduled'|'Completed'|'Cancelled' };
type Lead = z.output<typeof lead> & {
  _id: string; campaignId: string; assignedTo: string | null; keys: string[];
  status: typeof statuses[number]; createdAt: string; revenuePaise: number;
  followupAt?: string | null; followupNote?: string; demos: Demo[];
};

export async function registerCampaigns(app: FastifyInstance, db: Db, identity: (req: FastifyRequest) => Promise<User>) {
  const campaigns = db.collection<{_id: string; name: string; spendPaise: number; month: string}>('campaigns');
  const leads = db.collection<Lead>('metaLeads');
  const users = db.collection<{_id: string; role: string; active: boolean; name: string; email: string}>('users');
  await leads.createIndex({ campaignId: 1, keys: 1 }, { unique: true });
  const admin = async (req: FastifyRequest) => {
    const user = await identity(req);
    if (user.role !== 'admin') fail(403, 'Admin access required');
    return user;
  };
  const activeAssignee = async (assignee: string | null) => {
    if (assignee && !await users.findOne({ _id: assignee, role: 'sales', active: true })) fail(400, 'Choose an active salesperson');
  };
  const paramsId = (req: FastifyRequest) => id.parse((req.params as {id: string}).id);
  const month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
  app.get('/api/campaigns', async req => {
    const user = await identity(req);
    if (user.role === 'admin') return campaigns.find().sort({month:-1,name:1}).toArray();
    const ids = await leads.distinct('campaignId', {assignedTo:user.sub});
    return campaigns.find({_id:{$in:ids}}, {projection:{spendPaise:0}}).toArray();
  });
  app.post('/api/campaigns', async req => {
    await admin(req);
    const input = z.object({name:short, month, spendPaise:money}).parse(req.body);
    const record = {_id:randomUUID(), ...input};
    await campaigns.insertOne(record);
    return record;
  });
  app.patch('/api/campaigns/:id', async req => {
    await admin(req);
    const input = z.object({spendPaise:money}).parse(req.body);
    if (!(await campaigns.updateOne({_id:paramsId(req)},{$set:input})).matchedCount) fail(404,'Campaign not found');
    return {ok:true};
  });
  app.get('/api/meta-leads', async req => {
    const user = await identity(req);
    return leads.find(user.role === 'admin' ? {} : {assignedTo:user.sub}, {projection:{keys:0}}).sort({createdAt:-1}).toArray();
  });
  app.post('/api/meta-leads/import', async req => {
    await admin(req);
    const input = z.object({campaignId:id, assignedTo:id.nullable(), preview:z.boolean(), rows:z.array(z.unknown()).min(1).max(200)}).parse(req.body);
    if (!await campaigns.findOne({_id:input.campaignId})) fail(404,'Campaign not found');
    await activeAssignee(input.assignedTo);
    const results = [];
    const seen = new Set<string>();
    // shortcut: deduplicate contacts within a campaign, retain attribution across campaigns.
    for (const [index, row] of input.rows.entries()) {
      const parsed = lead.safeParse(row);
      if (!parsed.success) { results.push({index, status:'Invalid', reason:parsed.error.issues[0].message}); continue; }
      const data = parsed.data;
      const phone = data.phone.replace(/\D/g,'');
      if (data.phone && phone.length < 7) { results.push({index,status:'Invalid',reason:'Phone must contain at least seven digits'}); continue; }
      const keys = [...(data.email ? ['email:'+data.email.toLowerCase()] : []), ...(phone ? ['phone:'+phone.replace(/^91(?=\d{10}$)/,'')] : [])];
      const duplicate = keys.some(key => seen.has(key)) || !!await leads.findOne({campaignId:input.campaignId,keys:{$in:keys}});
      if (duplicate) { results.push({index,status:'Duplicate'}); continue; }
      keys.forEach(key => seen.add(key));
      if (!input.preview) {
        try { await leads.insertOne({_id:randomUUID(),...data,keys,campaignId:input.campaignId,assignedTo:input.assignedTo,status:'New',createdAt:now(),revenuePaise:0,demos:[]}); }
        catch (error) { if ((error as {code?:number}).code !== 11000) throw error; results.push({index,status:'Duplicate'}); continue; }
      }
      results.push({index,status:input.preview ? 'Ready' : 'Imported'});
    }
    return results;
  });
  app.post('/api/meta-leads/assign', async req => {
    await admin(req);
    const {ids,assignedTo} = z.object({ids:z.array(id).min(1).max(200),assignedTo:id.nullable()}).parse(req.body);
    await activeAssignee(assignedTo);
    const result = await leads.updateMany({_id:{$in:ids}},{$set:{assignedTo}});
    return {updated:result.matchedCount};
  });
  app.patch('/api/meta-leads/:id', async req => {
    const user = await identity(req);
    const fields = z.object({status:z.enum(statuses), revenuePaise:money, followupAt:z.iso.datetime().nullable(), followupNote:optional}).parse(req.body);
    if (fields.status !== 'Converted' && fields.revenuePaise) fail(400,'Record revenue on converted leads only');
    if (!(await leads.updateOne({_id:paramsId(req),...(user.role === 'admin' ? {} : {assignedTo:user.sub})},{$set:fields})).matchedCount) fail(404,'Lead not found');
    return {ok:true};
  });
  const meetingUrl = z.url({ protocol:/^https$/ }).refine(value => {
    const url = new URL(value);
    return !url.username && !url.password;
  }, 'Use an HTTPS meeting link');
  app.post('/api/meta-leads/:id/demos', async req => {
    const user = await identity(req);
    const data = z.object({when:z.iso.datetime(),url:meetingUrl,hostId:id.optional()}).parse(req.body);
    const hostId = user.role === 'admin' ? data.hostId ?? user.sub : user.sub;
    if (hostId !== user.sub) await activeAssignee(hostId);
    const demo: Demo = {id:randomUUID(),when:data.when,url:data.url,hostId,status:'Scheduled'};
    if (!(await leads.updateOne({_id:paramsId(req),...(user.role === 'admin' ? {} : {assignedTo:user.sub})},{$push:{demos:demo}})).matchedCount) fail(404,'Lead not found');
    return demo;
  });
  app.patch('/api/meta-leads/:id/demos/:demoId', async req => {
    const user = await identity(req);
    const demoId = id.parse((req.params as {demoId:string}).demoId);
    const {status} = z.object({status:z.enum(['Completed','Cancelled'])}).parse(req.body);
    const result = await leads.updateOne({_id:paramsId(req),...(user.role === 'admin' ? {} : {assignedTo:user.sub}),demos:{$elemMatch:{id:demoId,status:'Scheduled'}}},{$set:{'demos.$.status':status}});
    if (!result.matchedCount) fail(404,'Scheduled demo not found');
    return {ok:true};
  });
}
