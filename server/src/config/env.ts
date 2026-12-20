import 'dotenv/config';
import { z } from 'zod';

const flag = z.enum(['true', 'false']).default('false').transform(v => v === 'true');
const email = z.preprocess(v => v === '' ? undefined : v, z.string().trim().email().optional());
const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  MONGODB_URI: z.string().min(1),
  JWT_SECRET: z.string().min(32).refine(v => !v.startsWith('replace-with') && !v.includes('change-this'), 'Use a randomly generated secret'),
  CLIENT_ORIGIN: z.string().default('http://localhost:5173'),
  COOKIE_SECURE: flag,
  COOKIE_SAME_SITE: z.enum(['lax','strict','none']).default('lax'),
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  MAIL_ENABLED: flag,
  SMTP_HOST: z.string().trim().optional(),
  SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(587),
  SMTP_SECURE: flag,
  SMTP_USER: z.string().trim().optional(),
  SMTP_PASS: z.string().optional(),
  MAIL_FROM: email,
  MAIL_TO: email,
});
export function readConfig(input: NodeJS.ProcessEnv = process.env) {
  const env = schema.parse(input);
  const origins = env.CLIENT_ORIGIN.split(',').map(s => {
    const url = new URL(s.trim());
    if (!['http:', 'https:'].includes(url.protocol) || url.pathname !== '/' || url.search || url.hash || url.username || url.password) throw new Error('CLIENT_ORIGIN must contain HTTP(S) origins only');
    return url.origin;
  });
  if (env.COOKIE_SAME_SITE === 'none' && !env.COOKIE_SECURE) throw new Error('SameSite=None requires secure cookies');
  if (env.NODE_ENV === 'production' && !env.COOKIE_SECURE) throw new Error('Production requires COOKIE_SECURE=true and HTTPS');
  if (env.NODE_ENV === 'production' && origins.some(origin => !origin.startsWith('https://'))) throw new Error('Production requires HTTPS client origins');
  if (env.MAIL_ENABLED && (!env.SMTP_HOST || !env.SMTP_USER || !env.SMTP_PASS || !env.MAIL_FROM || !env.MAIL_TO)) throw new Error('Mail is enabled but SMTP credentials or sender/recipient are missing');
  if (env.MAIL_ENABLED && env.SMTP_PORT === 465 && !env.SMTP_SECURE) throw new Error('Port 465 requires SMTP_SECURE=true');
  return { ...env, origins, sessionMs: 8 * 60 * 60 * 1000 };
}
export type Config = ReturnType<typeof readConfig>;
