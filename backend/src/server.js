const { createApp } = require('./app');
const config = require('./config');
const { CloudApiSender } = require('./whatsapp/cloudApi');
const { startReminderJob } = require('./jobs/reminders');

const app = createApp({ sender: new CloudApiSender(config.whatsapp) });
app.listen(config.port, () => {
  console.log(`WhatsApp CRM API listening on http://localhost:${config.port}`);
  startReminderJob();
});
