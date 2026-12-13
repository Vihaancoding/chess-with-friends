// Netlify Scheduled Function: the competitive-cycle sweep (deadlines, reminders, new cycles) that server.js
// runs once a minute. On Netlify nothing runs between requests, so this keeps cycles on time.
process.env.SERVERLESS = '1';
const handler = require('../../lib/app');
exports.handler = async () => {
  if (handler.cycleSweep) await handler.cycleSweep().catch((e) => console.error('cycle sweep failed:', e && e.message));
  return { statusCode: 200, body: 'ok' };
};
exports.config = { schedule: '*/5 * * * *' };
