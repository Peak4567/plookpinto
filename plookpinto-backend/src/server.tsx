import dotenv from 'dotenv';
dotenv.config();

import { createApp } from './app.js';
import { checkConfig } from './config.js';
import { getPool } from './db.js';
import { startWorker } from './payments/worker.js';

const report = checkConfig();
for (const w of report.warnings) console.warn(`[config] warning: ${w}`);
if (report.errors.length > 0) {
  for (const e of report.errors) console.error(`[config] error: ${e}`);
  process.exit(1);
}

// Fail fast on connection setup (no network call happens until the first query).
getPool();

const app = createApp();

const PORT = Number(process.env['PORT']) || 8001;
app.listen(PORT, '0.0.0.0', (error?: Error) => {
  if (error) {
    console.error(`[server] cannot listen on port ${PORT}:`, error.message);
    process.exit(1);
  }
  console.log(`[server] payment server listening on port ${PORT}`);
});

if (process.env['DISABLE_WORKER'] !== 'true') {
  startWorker();
}
