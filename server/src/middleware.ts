import type { Request, Response, NextFunction, RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Admin, AdminSession } from './models.js';
import type { Config } from './config/env.js';

export const COOKIE_NAME = 'portfolio_token';
export interface AuthRequest extends Request { adminId?: string; sessionId?: string }
export const cookieOptions = (config: Config) => ({
  httpOnly: true, secure: config.COOKIE_SECURE, sameSite: config.COOKIE_SAME_SITE, path: '/',
});
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export const asyncRoute = (fn: (req: AuthRequest, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => { Promise.resolve(fn(req, res, next)).catch(next); };

export function requireAuth(config: Config): RequestHandler {
  return asyncRoute(async (req, res, next) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (typeof token !== 'string') return res.status(401).json({ message: 'Please sign in.' });
    let payload: jwt.JwtPayload;
    try {
      const result = jwt.verify(token, config.JWT_SECRET, { algorithms: ['HS256'], issuer: 'anas-portfolio', audience: 'admin' });
      if (typeof result === 'string' || !result.sub || !result.jti) throw new Error('Invalid session');
      payload = result;
    } catch { return res.status(401).json({ message: 'Your session has expired. Please sign in.' }); }
    const session = await AdminSession.findOne({ tokenHash: hashToken(token), adminId: payload.sub, expiresAt: { $gt: new Date() } }).select('_id adminId');
    if (!session || !await Admin.exists({ _id: session.adminId })) return res.status(401).json({ message: 'Your session has expired. Please sign in.' });
    req.adminId = String(session.adminId);
    req.sessionId = String(session._id);
    next();
  });
}

export function protectOrigin(config: Config): RequestHandler {
  return (req,res,next) => {
    if (['GET','HEAD','OPTIONS'].includes(req.method)) return next();
    const origin = req.get('origin');
    if ((origin && !config.origins.includes(origin)) || req.get('sec-fetch-site') === 'cross-site' && !origin) {
      res.status(403).json({ message: 'Request origin is not allowed.' }); return;
    }
    // Cookie-authenticated browser mutations require an explicit allowed origin.
    if (req.cookies?.[COOKIE_NAME] && !origin) {
      res.status(403).json({ message: 'Request origin is required.' }); return;
    }
    next();
  };
}

export function notFound(_req: Request, res: Response) {
  res.status(404).json({ message: 'Route not found.' });
}
export function errorHandler(err: unknown, _req: Request, res: Response, next: NextFunction) {
  if (res.headersSent) return next(err);
  if (err instanceof z.ZodError) {
    const fields = Object.fromEntries(err.issues.map(issue => [issue.path.join('.') || 'form', issue.message]));
    return res.status(400).json({ message: 'Please check the submitted fields.', fields });
  }
  const error = err as { name?: string; code?: number; status?: number; type?: string };
  if (error?.code === 11000) return res.status(409).json({ message: 'A record with this value already exists.' });
  if (error?.name === 'ValidationError' || error?.name === 'CastError') return res.status(400).json({ message: 'Invalid record data.' });
  if (error?.type === 'entity.too.large') return res.status(413).json({ message: 'The request is too large.' });
  if (error?.type === 'entity.parse.failed') return res.status(400).json({ message: 'Invalid JSON request.' });
  // Never include submitted data, database queries, SMTP responses or stack traces in client errors.
  console.error('API error:', error?.name || 'UnknownError', error?.code || '');
  return res.status(500).json({ message: 'Something went wrong. Please try again shortly.' });
}
