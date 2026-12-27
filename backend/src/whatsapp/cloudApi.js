const crypto = require('crypto');

/** Verifies Meta's X-Hub-Signature-256 header so only genuine WhatsApp webhooks are accepted. */
function verifySignature(rawBody, header, appSecret) {
  if (!appSecret || !header || !rawBody) return false;
  const expected = `sha256=${crypto.createHmac('sha256', appSecret).update(rawBody).digest('hex')}`;
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && crypto.timingSafeEqual(a, b); // constant-time comparison
}

/** Sends messages through the WhatsApp Cloud API. `fetchImpl` is injectable for tests. */
class CloudApiSender {
  constructor(cfg, fetchImpl = fetch) {
    this.cfg = cfg;
    this.fetch = fetchImpl;
  }

  async #post(payload) {
    const { apiVersion, phoneNumberId, accessToken } = this.cfg;
    const res = await this.fetch(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`WhatsApp API error ${res.status}: ${data.error?.message || 'unknown'}`);
    return data.messages?.[0]?.id ?? null; // the WhatsApp message id
  }

  sendText(to, body) {
    return this.#post({ to, type: 'text', text: { body } });
  }

  sendTemplate(to, name, language = 'en') {
    return this.#post({ to, type: 'template', template: { name, language: { code: language } } });
  }
}

module.exports = { CloudApiSender, verifySignature };
