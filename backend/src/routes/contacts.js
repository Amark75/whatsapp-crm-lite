const express = require('express');
const { z } = require('zod');
const { query, pool } = require('../db');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { asyncHandler, toSqlDateTime } = require('../utils');
const { forbidden, notFound, conflict, badRequest } = require('../errors');

const router = express.Router();
router.use(authenticate);

const SOURCES = ['instagram', 'facebook', 'website', 'walk_in', 'referral', 'whatsapp', 'other'];
const STAGES = ['new', 'contacted', 'trial_booked', 'member', 'lost'];
const WINDOW_HOURS = 24; // WhatsApp lets you send free-form text only within 24h of the customer's last message

// Keep digits only; E.164 numbers have 10 to 15 digits (country code included).
const phoneSchema = z.string().transform((v) => v.replace(/\D/g, '')).refine((v) => /^\d{10,15}$/.test(v),
  'Phone must be 10 to 15 digits including the country code');

const createSchema = z.object({
  name: z.string().min(2).max(120),
  phone: phoneSchema,
  source: z.enum(SOURCES).default('other'),
  optIn: z.boolean().default(false),
  notes: z.string().max(1000).optional(),
});
const updateSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  stage: z.enum(STAGES).optional(),
  optIn: z.boolean().optional(),
  notes: z.string().max(1000).optional(),
}).refine((v) => Object.keys(v).length > 0, 'Nothing to update');
const listSchema = z.object({
  stage: z.enum(STAGES).optional(),
  source: z.enum(SOURCES).optional(),
  q: z.string().max(60).optional(),
});
const textSchema = z.object({ body: z.string().min(1).max(4096) });
const templateSchema = z.object({ name: z.string().min(1).max(100), language: z.string().max(10).default('en') });
const followUpSchema = z.object({
  dueAt: z.string().datetime(),
  note: z.string().min(1).max(255),
});

async function getContact(id) {
  const [c] = await query('SELECT * FROM contacts WHERE id = ?', [Number(id)]);
  if (!c) throw notFound('Contact not found');
  return c;
}

const hoursSince = (sqlDate) => (Date.now() - new Date(`${sqlDate.replace(' ', 'T')}Z`).getTime()) / 36e5;

router.get('/', validate(listSchema, 'query'), asyncHandler(async (req, res) => {
  const where = [];
  const params = [];
  if (req.query.stage) { where.push('stage = ?'); params.push(req.query.stage); }
  if (req.query.source) { where.push('source = ?'); params.push(req.query.source); }
  if (req.query.q) { where.push('(name LIKE ? OR phone LIKE ?)'); params.push(`%${req.query.q}%`, `%${req.query.q}%`); }
  const rows = await query(
    `SELECT id, name, phone, source, stage, opt_in, last_inbound_at, created_at FROM contacts
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at DESC LIMIT 200`, params);
  res.json(rows);
}));

router.post('/', validate(createSchema), asyncHandler(async (req, res) => {
  const { name, phone, source, optIn, notes } = req.body;
  try {
    const r = await query('INSERT INTO contacts (name, phone, source, opt_in, notes) VALUES (?,?,?,?,?)',
      [name, phone, source, optIn ? 1 : 0, notes ?? null]);
    res.status(201).json({ id: r.insertId, name, phone, stage: 'new' });
  } catch (err) {
    if (err.code === 'ER_DUP_ENTRY') throw conflict('A contact with this phone number already exists');
    throw err;
  }
}));

router.get('/:id', asyncHandler(async (req, res) => {
  const contact = await getContact(req.params.id);
  const [messages, followUps] = await Promise.all([
    query('SELECT id, direction, body, created_at FROM messages WHERE contact_id = ? ORDER BY id DESC LIMIT 50', [contact.id]),
    query('SELECT id, due_at, note, done FROM follow_ups WHERE contact_id = ? ORDER BY due_at', [contact.id]),
  ]);
  res.json({ ...contact, messages, followUps });
}));

router.patch('/:id', validate(updateSchema), asyncHandler(async (req, res) => {
  const contact = await getContact(req.params.id);
  const map = { name: 'name', stage: 'stage', notes: 'notes', optIn: 'opt_in' };
  const sets = [];
  const params = [];
  for (const [key, value] of Object.entries(req.body)) {
    sets.push(`${map[key]} = ?`);
    params.push(key === 'optIn' ? (value ? 1 : 0) : value);
  }
  await query(`UPDATE contacts SET ${sets.join(', ')} WHERE id = ?`, [...params, contact.id]);
  res.json({ id: contact.id, updated: Object.keys(req.body) });
}));

async function guardCanMessage(contact, { requireWindow }) {
  if (!contact.opt_in) throw forbidden('This contact has not opted in to receive messages');
  if (requireWindow) {
    if (!contact.last_inbound_at || hoursSince(contact.last_inbound_at) > WINDOW_HOURS) {
      throw conflict('Outside the 24-hour WhatsApp window. Send an approved template message instead.');
    }
  }
}

async function recordOutbound(contactId, body, waMessageId) {
  await pool.execute('INSERT INTO messages (contact_id, direction, body, wa_message_id) VALUES (?, ?, ?, ?)',
    [contactId, 'out', body, waMessageId]);
}

router.post('/:id/messages', validate(textSchema), asyncHandler(async (req, res) => {
  const contact = await getContact(req.params.id);
  await guardCanMessage(contact, { requireWindow: true });
  const waId = await req.app.locals.sender.sendText(contact.phone, req.body.body);
  await recordOutbound(contact.id, req.body.body, waId);
  if (contact.stage === 'new') await query("UPDATE contacts SET stage = 'contacted' WHERE id = ?", [contact.id]);
  res.status(201).json({ sent: true, waMessageId: waId });
}));

router.post('/:id/template', validate(templateSchema), asyncHandler(async (req, res) => {
  const contact = await getContact(req.params.id);
  await guardCanMessage(contact, { requireWindow: false }); // templates may be sent outside the 24h window
  const waId = await req.app.locals.sender.sendTemplate(contact.phone, req.body.name, req.body.language);
  await recordOutbound(contact.id, `[template:${req.body.name}]`, waId);
  if (contact.stage === 'new') await query("UPDATE contacts SET stage = 'contacted' WHERE id = ?", [contact.id]);
  res.status(201).json({ sent: true, waMessageId: waId });
}));

router.post('/:id/followups', validate(followUpSchema), asyncHandler(async (req, res) => {
  const contact = await getContact(req.params.id);
  const due = new Date(req.body.dueAt);
  if (Number.isNaN(due.getTime())) throw badRequest('Invalid dueAt');
  const r = await query('INSERT INTO follow_ups (contact_id, due_at, note) VALUES (?,?,?)',
    [contact.id, toSqlDateTime(req.body.dueAt), req.body.note]);
  res.status(201).json({ id: r.insertId });
}));

module.exports = router;
