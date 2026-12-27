const express = require('express');
const { z } = require('zod');
const { query } = require('../db');
const { authenticate } = require('../middleware/auth');
const { validate } = require('../middleware/validate');
const { asyncHandler } = require('../utils');
const { notFound } = require('../errors');

const router = express.Router();
router.use(authenticate);

const listSchema = z.object({ due: z.enum(['true', 'false']).optional() });

// ?due=true -> only open follow-ups whose time has come (the call list for today).
router.get('/', validate(listSchema, 'query'), asyncHandler(async (req, res) => {
  const dueOnly = req.query.due === 'true';
  const rows = await query(
    `SELECT f.id, f.due_at, f.note, f.done, c.id AS contact_id, c.name, c.phone
       FROM follow_ups f JOIN contacts c ON c.id = f.contact_id
      WHERE f.done = 0 ${dueOnly ? 'AND f.due_at <= UTC_TIMESTAMP()' : ''}
      ORDER BY f.due_at`);
  res.json(rows);
}));

router.patch('/:id/done', asyncHandler(async (req, res) => {
  const r = await query('UPDATE follow_ups SET done = 1 WHERE id = ?', [Number(req.params.id)]);
  if (!r.affectedRows) throw notFound('Follow-up not found');
  res.json({ id: Number(req.params.id), done: true });
}));

module.exports = router;
