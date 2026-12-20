import { z } from 'zod';
const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);
export const slug = trimmed(2, 120).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase words separated by hyphens');
export const id = z.string().regex(/^[a-fA-F0-9]{24}$/, 'Invalid record ID');
const optionalUrl = z.union([
  z.literal(''),
  z.string().trim().max(2048).url().refine(value => {
    try { const url = new URL(value); return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password; } catch { return false; }
  }, 'Enter a valid HTTP or HTTPS URL'),
]).optional();
export const projectInput = z.object({
  title: trimmed(2, 100), slug, category: trimmed(2, 80),
  description: trimmed(10, 1500),
  stack: z.array(trimmed(1, 50)).min(1).max(20).transform(items => [...new Set(items)]),
  liveUrl: optionalUrl, githubUrl: optionalUrl,
  featured: z.boolean().optional(), order: z.number().int().min(0).max(9999).optional(),
}).strict();
// A dedicated schema avoids applying create defaults during a partial update.
export const contactInput = z.object({
  name: trimmed(2, 100), email: z.string().trim().max(200).email(),
  requestId: z.string().uuid().optional(),
  message: trimmed(10, 3000), website: z.string().max(500).optional().default(''),
}).strict();
export const loginInput = z.object({
  email: z.string().trim().max(200).email().transform(v => v.toLowerCase()),
  password: z.string().min(1).max(72).refine(v => Buffer.byteLength(v) <= 72, 'Password is too long'),
}).strict();
export const profileInput = z.object({
  name: trimmed(2, 100), role: trimmed(2, 100), location: trimmed(2, 100), summary: trimmed(10, 1000),
}).strict();
export const pagination = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
}).strict();
