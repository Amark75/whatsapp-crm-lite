const express = require('express');
const config = require('../config');
const { pool } = require('../db');
const { asyncHandler } = require('../utils');
const { verifySignature } = require('../whatsapp/cloudApi');

const router = express.Router();

// Step 1: Meta calls this once when you register the webhook, to prove that you own the endpoint.
router.get('/', (req, res) => {
  const { 'hub.mode': mode, 'hub.verify_token': token, 'hub.challenge': challenge } = req.query;
  if (mode === 'subscribe' && config.whatsapp.verifyToken && token === config.whatsapp.verifyToken) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

const messageText = (m) => (m.type === 'text' ? m.text?.body ?? '' : `[${m.type} message]`);

/** Store one inbound message. Safe to run twice for the same message (WhatsApp may redeliver). */
async function handleInbound(message, profileName) {
  const phone = String(message.from).replace(/\D/g, '');
  await pool.execute(
    `INSERT INTO contacts (name, phone, source, opt_in, last_inbound_at)
     VALUES (?, ?, 'whatsapp', 1, UTC_TIMESTAMP())
     ON DUPLICATE KEY UPDATE last_inbound_at = UTC_TIMESTAMP(), opt_in = 1`,
    [(profileName || phone).slice(0, 120), phone]);
  const [[contact]] = await pool.execute('SELECT id FROM contacts WHERE phone = ?', [phone]);
  await pool.execute(
    'INSERT IGNORE INTO messages (contact_id, direction, body, wa_message_id) VALUES (?, ?, ?, ?)',
    [contact.id, 'in', messageText(message), message.id]);
}

// Step 2: Meta POSTs every inbound message here. We verify the signature, store it, and always answer 200 fast.
router.post('/', asyncHandler(async (req, res) => {
  if (!verifySignature(req.rawBody, req.get('x-hub-signature-256'), config.whatsapp.appSecret)) {
    return res.sendStatus(401);
  }
  for (const entry of req.body.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const profileName = change.value?.contacts?.[0]?.profile?.name;
      for (const message of change.value?.messages ?? []) {
        await handleInbound(message, profileName);
      }
    }
  }
  return res.sendStatus(200);
}));

module.exports = router;
