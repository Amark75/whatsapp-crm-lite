process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-change-me';
process.env.DB_NAME = process.env.DB_NAME || 'wa_crm_test';
process.env.WA_APP_SECRET = 'app-secret-for-tests';
process.env.WA_VERIFY_TOKEN = 'verify-me';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const request = require('supertest');
const bcrypt = require('bcryptjs');

const config = require('../src/config');
const { pool } = require('../src/db');
const { createApp } = require('../src/app');
const { verifySignature, CloudApiSender } = require('../src/whatsapp/cloudApi');
const { sendDueFollowUpReminders } = require('../src/jobs/reminders');

// A fake WhatsApp sender records what would have been sent. No real network calls.
const sent = [];
const fakeSender = {
  async sendText(to, body) { sent.push({ kind: 'text', to, body }); return `wamid.out.${sent.length}`; },
  async sendTemplate(to, name) { sent.push({ kind: 'template', to, name }); return `wamid.tpl.${sent.length}`; },
};
const app = createApp({ sender: fakeSender });
let token;

const signed = (payload) => {
  const raw = JSON.stringify(payload);
  const sig = `sha256=${crypto.createHmac('sha256', process.env.WA_APP_SECRET).update(raw).digest('hex')}`;
  return { raw, sig };
};
const inboundPayload = (from, id, text, name = 'Riya') => ({
  entry: [{ changes: [{ value: {
    contacts: [{ profile: { name } }],
    messages: [{ from, id, type: 'text', text: { body: text } }],
  } }] }],
});
const auth = () => ({ Authorization: `Bearer ${token}` });

before(async () => {
  const { database, ...conn } = config.db;
  const c = await mysql.createConnection({ ...conn, multipleStatements: true });
  await c.query(`DROP DATABASE IF EXISTS \`${database}\``);
  await c.query(`CREATE DATABASE \`${database}\``);
  await c.query(`USE \`${database}\``);
  await c.query(fs.readFileSync(path.join(__dirname, '../sql/schema.sql'), 'utf8'));
  await c.end();
  await pool.execute('INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)',
    ['Staff', 'staff@test.com', await bcrypt.hash('Passw0rd!x', 4), 'staff']);
  const res = await request(app).post('/api/auth/login').send({ email: 'staff@test.com', password: 'Passw0rd!x' });
  token = res.body.token;
});

after(async () => { await pool.end(); });

const post = (url, body) => request(app).post(url).set(auth()).send(body);

test('API requires authentication', async () => {
  assert.equal((await request(app).get('/api/contacts')).status, 401);
});

test('signature check accepts genuine and rejects forged payloads', () => {
  const raw = Buffer.from('{"a":1}');
  const good = `sha256=${crypto.createHmac('sha256', 's').update(raw).digest('hex')}`;
  assert.equal(verifySignature(raw, good, 's'), true);
  assert.equal(verifySignature(raw, good, 'other-secret'), false);
  assert.equal(verifySignature(raw, 'sha256=bad', 's'), false);
  assert.equal(verifySignature(raw, undefined, 's'), false);
});

test('webhook verification handshake', async () => {
  const ok = await request(app).get('/webhook/whatsapp')
    .query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'verify-me', 'hub.challenge': '12345' });
  assert.equal(ok.status, 200);
  assert.equal(ok.text, '12345');
  const bad = await request(app).get('/webhook/whatsapp')
    .query({ 'hub.mode': 'subscribe', 'hub.verify_token': 'wrong', 'hub.challenge': '1' });
  assert.equal(bad.status, 403);
});

test('webhook rejects an unsigned or wrongly signed request (401)', async () => {
  const payload = inboundPayload('919800000001', 'wamid.x1', 'hi');
  assert.equal((await request(app).post('/webhook/whatsapp').send(payload)).status, 401);
  const res = await request(app).post('/webhook/whatsapp').set('x-hub-signature-256', 'sha256=deadbeef')
    .set('Content-Type', 'application/json').send(JSON.stringify(payload));
  assert.equal(res.status, 401);
});

test('inbound message creates a contact, stores the message, and is deduplicated on redelivery', async () => {
  const { raw, sig } = signed(inboundPayload('919800000001', 'wamid.in.1', 'Hi, do you have morning yoga classes?'));
  for (let i = 0; i < 2; i++) { // simulate WhatsApp delivering the same webhook twice
    const res = await request(app).post('/webhook/whatsapp')
      .set('x-hub-signature-256', sig).set('Content-Type', 'application/json').send(raw);
    assert.equal(res.status, 200);
  }
  const list = await request(app).get('/api/contacts?q=9198000').set(auth());
  assert.equal(list.body.length, 1);
  assert.equal(list.body[0].source, 'whatsapp');
  assert.equal(list.body[0].name, 'Riya');
  const detail = await request(app).get(`/api/contacts/${list.body[0].id}`).set(auth());
  assert.equal(detail.body.messages.length, 1); // not 2
  assert.equal(detail.body.messages[0].direction, 'in');
});

test('contact validation: bad phone (400) and duplicate phone (409)', async () => {
  assert.equal((await post('/api/contacts', { name: 'Bad Phone', phone: '12' })).status, 400);
  const ok = await post('/api/contacts', { name: 'Arjun', phone: '+91 98765-43210', source: 'instagram', optIn: true });
  assert.equal(ok.status, 201);
  assert.equal(ok.body.phone, '919876543210'); // normalized to digits
  assert.equal((await post('/api/contacts', { name: 'Arjun Again', phone: '919876543210' })).status, 409);
});

test('free-text reply works inside the 24h window and moves the lead to "contacted"', async () => {
  const [riya] = (await request(app).get('/api/contacts?q=Riya').set(auth())).body;
  const res = await post(`/api/contacts/${riya.id}/messages`, { body: 'Yes! Classes run daily at 6:30 and 8:00 AM.' });
  assert.equal(res.status, 201);
  assert.deepEqual(sent.at(-1), { kind: 'text', to: '919800000001', body: 'Yes! Classes run daily at 6:30 and 8:00 AM.' });
  const detail = await request(app).get(`/api/contacts/${riya.id}`).set(auth());
  assert.equal(detail.body.stage, 'contacted');
  assert.equal(detail.body.messages.length, 2);
});

test('consent guard: cannot message a contact who has not opted in (403)', async () => {
  const c = await post('/api/contacts', { name: 'No Consent', phone: '919811111111', optIn: false });
  const res = await post(`/api/contacts/${c.body.id}/messages`, { body: 'Hello' });
  assert.equal(res.status, 403);
  assert.equal((await post(`/api/contacts/${c.body.id}/template`, { name: 'welcome' })).status, 403);
});

test('24-hour window guard: free text is blocked (409) but a template is allowed', async () => {
  const c = await post('/api/contacts', { name: 'Old Lead', phone: '919822222222', optIn: true });
  const blocked = await post(`/api/contacts/${c.body.id}/messages`, { body: 'Hello again' });
  assert.equal(blocked.status, 409); // never wrote to us, so there is no open window
  const tpl = await post(`/api/contacts/${c.body.id}/template`, { name: 'class_reminder', language: 'en' });
  assert.equal(tpl.status, 201);
  assert.equal(sent.at(-1).kind, 'template');
  // an old inbound message (30h ago) also closes the window
  await pool.execute('UPDATE contacts SET last_inbound_at = DATE_SUB(UTC_TIMESTAMP(), INTERVAL 30 HOUR) WHERE id = ?', [c.body.id]);
  assert.equal((await post(`/api/contacts/${c.body.id}/messages`, { body: 'Hello' })).status, 409);
});

test('stage updates are validated', async () => {
  const [arjun] = (await request(app).get('/api/contacts?q=98765').set(auth())).body;
  assert.equal((await request(app).patch(`/api/contacts/${arjun.id}`).set(auth()).send({ stage: 'member' })).status, 200);
  assert.equal((await request(app).patch(`/api/contacts/${arjun.id}`).set(auth()).send({ stage: 'vip' })).status, 400);
  assert.equal((await request(app).get('/api/contacts/999999').set(auth())).status, 404);
});

test('follow-ups: due list, one-time reminders, and marking done', async () => {
  const [riya] = (await request(app).get('/api/contacts?q=Riya').set(auth())).body;
  const past = new Date(Date.now() - 3600e3).toISOString();
  const future = new Date(Date.now() + 86400e3).toISOString();
  const f1 = await post(`/api/contacts/${riya.id}/followups`, { dueAt: past, note: 'Offer a free trial class' });
  await post(`/api/contacts/${riya.id}/followups`, { dueAt: future, note: 'Check in next week' });
  assert.equal(f1.status, 201);

  const due = await request(app).get('/api/followups?due=true').set(auth());
  assert.equal(due.body.length, 1);
  assert.equal(due.body[0].note, 'Offer a free trial class');

  const messages = [];
  const notifier = { notify: async (t) => { messages.push(t); } };
  assert.equal(await sendDueFollowUpReminders(notifier), 1);
  assert.equal(await sendDueFollowUpReminders(notifier), 0); // reminded only once
  assert.match(messages[0], /Riya/);

  assert.equal((await request(app).patch(`/api/followups/${f1.body.id}/done`).set(auth())).status, 200);
  assert.equal((await request(app).get('/api/followups?due=true').set(auth())).body.length, 0);
});

test('pipeline stats: stages, sources, conversion rate', async () => {
  const res = await request(app).get('/api/stats/pipeline').set(auth());
  assert.equal(res.status, 200);
  assert.equal(res.body.totalContacts, 4);
  assert.equal(res.body.byStage.member, 1);
  assert.equal(res.body.conversionRate, 0.25);
  const instagram = res.body.bySource.find((s) => s.source === 'instagram');
  assert.equal(instagram.converted, 1);
});

test('CloudApiSender builds the right request and surfaces API errors', async () => {
  const calls = [];
  const okFetch = async (url, opts) => { calls.push({ url, opts }); return { ok: true, json: async () => ({ messages: [{ id: 'wamid.123' }] }) }; };
  const sender = new CloudApiSender({ apiVersion: 'v20.0', phoneNumberId: '555', accessToken: 'tok' }, okFetch);
  assert.equal(await sender.sendText('919800000001', 'hi'), 'wamid.123');
  assert.equal(calls[0].url, 'https://graph.facebook.com/v20.0/555/messages');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer tok');
  const body = JSON.parse(calls[0].opts.body);
  assert.deepEqual([body.messaging_product, body.type, body.to], ['whatsapp', 'text', '919800000001']);

  const failing = new CloudApiSender({ apiVersion: 'v20.0', phoneNumberId: '555', accessToken: 'tok' },
    async () => ({ ok: false, status: 400, json: async () => ({ error: { message: 'Invalid parameter' } }) }));
  await assert.rejects(() => failing.sendText('1', 'x'), /Invalid parameter/);
});
