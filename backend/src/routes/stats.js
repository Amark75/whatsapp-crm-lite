const express = require('express');
const { query } = require('../db');
const { authenticate } = require('../middleware/auth');
const { asyncHandler } = require('../utils');

const router = express.Router();
router.use(authenticate);

router.get('/pipeline', asyncHandler(async (_req, res) => {
  const [byStage, bySource, [overdue]] = await Promise.all([
    query('SELECT stage, COUNT(*) AS total FROM contacts GROUP BY stage'),
    query(`SELECT source, COUNT(*) AS total, SUM(stage = 'member') AS converted
             FROM contacts GROUP BY source ORDER BY total DESC`),
    query('SELECT COUNT(*) AS total FROM follow_ups WHERE done = 0 AND due_at <= UTC_TIMESTAMP()'),
  ]);
  const stages = Object.fromEntries(byStage.map((r) => [r.stage, Number(r.total)]));
  const total = Object.values(stages).reduce((a, b) => a + b, 0);
  res.json({
    totalContacts: total,
    byStage: stages,
    conversionRate: total ? Number(((stages.member || 0) / total).toFixed(3)) : 0, // members / all contacts
    bySource: bySource.map((r) => ({
      source: r.source, total: Number(r.total), converted: Number(r.converted),
    })),
    overdueFollowUps: Number(overdue.total),
  });
}));

module.exports = router;
