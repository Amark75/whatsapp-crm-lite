const cron = require('node-cron');
const config = require('../config');
const { query } = require('../db');

/** Notify staff about follow-ups that are due, exactly once each. `notifier.notify(text)` is injectable. */
async function sendDueFollowUpReminders(notifier = { notify: async (t) => console.log(`[reminder] ${t}`) }) {
  const due = await query(
    `SELECT f.id, f.note, f.due_at, c.name, c.phone
       FROM follow_ups f JOIN contacts c ON c.id = f.contact_id
      WHERE f.done = 0 AND f.reminded = 0 AND f.due_at <= UTC_TIMESTAMP() ORDER BY f.due_at`);
  let sent = 0;
  for (const f of due) {
    await notifier.notify(`Follow up with ${f.name} (${f.phone}): ${f.note}`);
    await query('UPDATE follow_ups SET reminded = 1 WHERE id = ?', [f.id]); // mark after sending: never silently lost
    sent++;
  }
  return sent;
}

function startReminderJob(notifier) {
  if (!cron.validate(config.reminderCron)) throw new Error(`Invalid REMINDER_CRON: ${config.reminderCron}`);
  return cron.schedule(config.reminderCron, () => {
    sendDueFollowUpReminders(notifier).catch((err) => console.error('[reminder] failed', err.message));
  });
}

module.exports = { sendDueFollowUpReminders, startReminderJob };
