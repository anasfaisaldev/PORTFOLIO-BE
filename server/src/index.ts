import { readConfig } from './config/env.js';
import { connectDB } from './config/db.js';
import { createApp } from './app.js';
import { startMailWorker } from './mail.js';
import mongoose from 'mongoose';
import { Admin, AdminSession, ContactMessage, Profile, Project } from './models.js';
import { ZodError } from 'zod';

async function start() {
  const config = readConfig();
  await connectDB(config.MONGODB_URI);
  await Promise.all([Admin.init(), AdminSession.init(), ContactMessage.init(), Profile.init(), Project.init()]);
  const app = createApp(config);
  const stopMail = startMailWorker(config);
  const server = app.listen(config.PORT, () => console.log(`Portfolio listening on port ${config.PORT}`));
  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const timeout = setTimeout(() => process.exit(1), 50_000).unref();
    server.closeIdleConnections();
    await Promise.all([new Promise<void>(resolve => server.close(() => resolve())), stopMail()]);
    await mongoose.disconnect();
    clearTimeout(timeout);
  };
  process.on('SIGTERM', () => { void shutdown(); });
  process.on('SIGINT', () => { void shutdown(); });
}
start().catch(error => {
  // Startup errors are intentionally terse to avoid logging connection secrets.
  if (error instanceof ZodError) console.error('Invalid configuration fields:', error.issues.map(issue => issue.path.join('.')).join(', '));
  else console.error('Startup failed:', error?.name || 'Error', '- check environment variables, database connectivity and indexes.');
  process.exit(1);
});
