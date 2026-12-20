import { readConfig } from './config/env.js';
import { createMailTransport } from './mail.js';

async function check() {
  const config = readConfig();
  if (!config.MAIL_ENABLED) throw new Error('Set MAIL_ENABLED=true and complete SMTP settings first.');
  const transport = createMailTransport(config);
  try {
    await transport.verify();
    console.log('SMTP connection and authentication successful. Submit the contact form to test delivery to MAIL_TO.');
  } finally { transport.close(); }
}
check().catch(() => {
  console.error('SMTP verification failed. Check your host, port, TLS setting, credentials and provider access. No email was sent.');
  process.exitCode = 1;
});
