import nodemailer from 'nodemailer';
import { randomUUID } from 'node:crypto';
import { ContactMessage } from './models.js';
import type { Config } from './config/env.js';

const MAX_ATTEMPTS = 5;
const LEASE_MS = 5 * 60_000;
const RETRY_DELAY = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000];
type Contact = { _id: unknown; name: string; email: string; message: string; createdAt?: Date };
export function buildNotification(config: Pick<Config,'MAIL_FROM'|'MAIL_TO'>, contact: Contact) {
  return {
    from: config.MAIL_FROM!,
    to: config.MAIL_TO!,
    replyTo: contact.email,
    subject: 'New portfolio inquiry',
    text: [
      'You received a new message through your portfolio.', '',
      'Name: ' + contact.name, 'Email: ' + contact.email,
      'Reference: ' + String(contact._id), '', 'Message:', contact.message,
      '', 'Reply to this email to contact the sender. The inquiry is also stored in your admin inbox.',
    ].join('\n'),
    disableFileAccess: true,
    disableUrlAccess: true,
  };
}

export function createMailTransport(config: Config) {
  return nodemailer.createTransport({
    host: config.SMTP_HOST!, port: config.SMTP_PORT, secure: config.SMTP_SECURE, requireTLS: !config.SMTP_SECURE,
    auth: { user: config.SMTP_USER!, pass: config.SMTP_PASS! },
    connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 30_000,
    disableFileAccess: true, disableUrlAccess: true,
  });
}

export function startMailWorker(config: Config) {
  if (!config.MAIL_ENABLED) {
    console.log('Email notifications disabled; contact messages are stored in the admin inbox.');
    return async () => {};
  }
  const transport = createMailTransport(config);

  async function tick() {
    // Any job interrupted on its final attempt becomes visible as failed instead of hanging.
    await ContactMessage.updateMany(
      { mailStatus: 'sending', mailLeaseUntil: { $lte: new Date() }, mailAttempts: { $gte: MAX_ATTEMPTS } },
      { $set: { mailStatus: 'failed' }, $unset: { mailLeaseUntil: 1, mailLeaseId: 1 } }
    );
    const leaseId = randomUUID();
    const now = new Date();
    const job = await ContactMessage.findOneAndUpdate(
      { mailAttempts: { $lt: MAX_ATTEMPTS }, $or: [
        { mailStatus: 'queued', nextMailAttemptAt: { $lte: now } },
        { mailStatus: 'sending', mailLeaseUntil: { $lte: now } },
      ] },
      { $set: { mailStatus: 'sending', mailLeaseUntil: new Date(now.getTime() + LEASE_MS), mailLeaseId: leaseId }, $inc: { mailAttempts: 1 } },
      { returnDocument: 'after', sort: { createdAt: 1 } },
    );
    if (!job) return;
    const filter = { _id: job._id, mailLeaseId: leaseId, mailStatus: 'sending' as const };
    let delivered = false;
    try {
      const info = await transport.sendMail(buildNotification(config, job));
      if (!info.accepted?.length) throw new Error('SMTP did not accept recipient');
      delivered = true;
    } catch {
      const final = job.mailAttempts >= MAX_ATTEMPTS;
      await ContactMessage.updateOne(filter, {
        $set: { mailStatus: final ? 'failed' : 'queued', nextMailAttemptAt: new Date(Date.now() + (RETRY_DELAY[job.mailAttempts - 1] ?? 60_000)) },
        $unset: { mailLeaseUntil: 1, mailLeaseId: 1 },
      });
      console.error('SMTP notification attempt failed; message remains in the admin inbox.');
    }
    // Keep DB failures separate from transport failures. An interrupted acknowledgement can
    // produce a duplicate notification after lease expiry; contact data itself is not duplicated.
    if (delivered) await ContactMessage.updateOne(filter, {
      $set: { mailStatus: 'sent', mailSentAt: new Date() },
      $unset: { mailLeaseUntil: 1, mailLeaseId: 1, nextMailAttemptAt: 1 },
    });
  }
  let running: Promise<void> | undefined;
  let stopped = false;
  function schedule() {
    if (stopped || running) return;
    running = tick().catch(() => console.error('Mail queue temporarily unavailable.')).finally(() => { running = undefined; });
  }
  const timer = setInterval(schedule, 3_000);
  timer.unref();
  schedule();
  return async () => {
    stopped = true;
    clearInterval(timer);
    await running;
    transport.close();
  };
}
