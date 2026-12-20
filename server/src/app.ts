import express from 'express';
import cors from 'cors';
import helmetPkg from 'helmet';
import cookieParser from 'cookie-parser';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import mongoose from 'mongoose';
import { z } from 'zod';
import type { Config } from './config/env.js';
import { Admin, AdminSession, ContactMessage, Profile, Project } from './models.js';
import { asyncRoute, COOKIE_NAME, cookieOptions, errorHandler, hashToken, notFound, protectOrigin, requireAuth } from './middleware.js';
import { contactInput, id, loginInput, pagination, profileInput, projectInput, slug } from './validation.js';
import { defaultProfile } from './defaults.js';
import type { Request, Response } from 'express';
import { readConfig } from './config/env.js';
import { connectDB } from './config/db.js';

// helmet ke types NodeNext me default-import par callable nahi hote, isliye safe tareeqa
const helmet = (helmetPkg as any).default ?? helmetPkg;

// Valid bcrypt fallback hash prevents a cheap timing distinction for unknown accounts.
const dummyHash = '$2a$12$Q6WAO2GrKCRjZf9dyicFbeK6/DrwKFwusVsHUdAZ21CKGKApGc6Tu';

export function createApp(config: Config, clientDir = resolve(process.cwd(), '../client/dist')) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.TRUST_PROXY_HOPS);
  app.use(helmet({
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'"],
      fontSrc: ["'self'"], imgSrc: ["'self'", 'data:'],
      connectSrc: ["'self'"], frameSrc: ["'none'"], objectSrc: ["'none'"],
      upgradeInsecureRequests: config.NODE_ENV === 'production' ? [] : null,
    } },
    strictTransportSecurity: config.NODE_ENV === 'production' ? undefined : false,
  }));
  app.use(cors({ origin: (origin, callback) => callback(null, !!origin && config.origins.includes(origin)), credentials: true }));
  app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); res.set('X-Robots-Tag','noindex'); next(); });
  app.use('/admin', (_req,res,next) => { res.set('X-Robots-Tag','noindex, nofollow'); next(); });
  app.use(express.json({ limit: '24kb' }));
  app.use(cookieParser());
  app.use('/api', protectOrigin(config));

  const limiter = (limit: number, message: string) => rateLimit({
    windowMs: 15 * 60_000, limit, standardHeaders: 'draft-7', legacyHeaders: false, message: { message },
  });
  const contactLimiter = limiter(5, 'Too many contact attempts. Please try again in 15 minutes.');
  const loginLimiter = limiter(8, 'Too many sign-in attempts. Please try again in 15 minutes.');

  app.get('/api/health', (_req, res) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({ status: ready ? 'ok' : 'unavailable' });
  });
  app.get('/api/projects', asyncRoute(async (_req, res) => {
    res.json(await Project.find().sort({ featured: -1, order: 1, createdAt: -1 }).select('-__v').lean());
  }));
  app.get('/api/projects/:slug', asyncRoute(async (req, res) => {
    const project = await Project.findOne({ slug: slug.parse(req.params.slug) }).select('-__v').lean();
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    res.json(project);
  }));
  app.get('/api/profile', asyncRoute(async (_req, res) => {
    res.json(await Profile.findOne().select('name role location summary -_id').lean() || defaultProfile);
  }));
  app.post('/api/contact', contactLimiter, asyncRoute(async (req, res) => {
    // Silently catch automated submissions without storing user-supplied spam.
    if (typeof req.body?.website === 'string' && req.body.website.trim()) return res.status(202).json({ message: 'Message received.' });
    const data = contactInput.parse(req.body);
    try {
      await ContactMessage.create({
        name: data.name, email: data.email, message: data.message,
        ...(data.requestId ? { requestId: data.requestId } : {}),
        mailStatus: config.MAIL_ENABLED ? 'queued' : 'disabled',
        ...(config.MAIL_ENABLED ? { nextMailAttemptAt: new Date() } : {}),
      });
    } catch (error) {
      if (!data.requestId || (error as {code?:number}).code !== 11000) throw error;
      const previous = await ContactMessage.findOne({ requestId: data.requestId }).select('name email message').lean();
      if (!previous || previous.name !== data.name || previous.email !== data.email.toLowerCase() || previous.message !== data.message) {
        return res.status(409).json({ message: 'This request reference has already been used.' });
      }
      return res.status(200).json({ message: 'Your message has already been received.' });
    }
    res.status(201).json({ message: 'Your message has been received.' });
  }));

  app.post('/api/admin/login', loginLimiter, asyncRoute(async (req, res) => {
    const data = loginInput.parse(req.body);
    const admin = await Admin.findOne({ email: data.email }).select('+passwordHash');
    const valid = await bcrypt.compare(data.password, admin?.passwordHash || dummyHash);
    if (!admin || !valid) return res.status(401).json({ message: 'Invalid email or password.' });
    const token = jwt.sign({}, config.JWT_SECRET, {
      algorithm: 'HS256', subject: String(admin._id), issuer: 'anas-portfolio', audience: 'admin',
      jwtid: randomUUID(), expiresIn: Math.floor(config.sessionMs / 1000),
    });
    await AdminSession.create({ adminId: admin._id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + config.sessionMs) });
    // Revoke the previous cookie session if signing in again.
    if (typeof req.cookies?.[COOKIE_NAME] === 'string') await AdminSession.deleteOne({ tokenHash: hashToken(req.cookies[COOKIE_NAME]) });
    res.cookie(COOKIE_NAME, token, { ...cookieOptions(config), maxAge: config.sessionMs });
    res.json({ email: admin.email });
  }));
  app.post('/api/admin/logout', asyncRoute(async (req, res) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (typeof token === 'string') await AdminSession.deleteOne({ tokenHash: hashToken(token) });
    res.clearCookie(COOKIE_NAME, cookieOptions(config)).json({ message: 'Signed out.' });
  }));
  const adminRouter = express.Router();
  adminRouter.use(requireAuth(config));
  adminRouter.get('/me', asyncRoute(async (req, res) => {
    const admin = await Admin.findById(req.adminId).select('email').lean();
    if (!admin) return res.status(401).json({ message: 'Your account is unavailable.' });
    res.json({ email: admin.email });
  }));
  adminRouter.get('/projects', asyncRoute(async (_req, res) => {
    res.json(await Project.find().sort({ order: 1, createdAt: -1 }).lean());
  }));
  adminRouter.post('/projects', asyncRoute(async (req,res) => {
    res.status(201).json(await Project.create(projectInput.parse(req.body)));
  }));
  adminRouter.get('/projects/:id', asyncRoute(async (req,res) => {
    const project = await Project.findById(id.parse(req.params.id)).lean();
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    res.json(project);
  }));
  adminRouter.put('/projects/:id', asyncRoute(async (req,res) => {
    const project = await Project.findByIdAndUpdate(id.parse(req.params.id), { $set: projectInput.parse(req.body) }, { returnDocument: 'after', runValidators: true });
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    res.json(project);
  }));
  adminRouter.patch('/projects/:id', asyncRoute(async (req,res) => {
    const data = projectInput.partial().parse(req.body);
    const project = await Project.findByIdAndUpdate(id.parse(req.params.id), { $set: data }, { returnDocument: 'after', runValidators: true });
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    res.json(project);
  }));
  adminRouter.delete('/projects/:id', asyncRoute(async (req,res) => {
    const project = await Project.findByIdAndDelete(id.parse(req.params.id));
    if (!project) return res.status(404).json({ message: 'Project not found.' });
    res.json({ message: 'Project deleted.' });
  }));
  adminRouter.get('/messages', asyncRoute(async (req,res) => {
    const { page, limit } = pagination.parse(req.query);
    const [items, total, unread] = await Promise.all([
      ContactMessage.find().sort({ createdAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).select('-mailLeaseId -mailLeaseUntil -requestId -__v').lean(),
      ContactMessage.countDocuments(), ContactMessage.countDocuments({ read: false }),
    ]);
    res.json({ items, total, unread, page, limit, mailEnabled: config.MAIL_ENABLED });
  }));
  adminRouter.patch('/messages/:id/read', asyncRoute(async (req,res) => {
    const { read } = z.object({ read: z.boolean().default(true) }).strict().parse(req.body || {});
    const msg = await ContactMessage.findByIdAndUpdate(id.parse(req.params.id), { $set: { read } }, { returnDocument: 'after' }).select('-mailLeaseId -mailLeaseUntil -requestId');
    if (!msg) return res.status(404).json({ message: 'Message not found.' });
    res.json(msg);
  }));
  adminRouter.post('/messages/:id/retry', asyncRoute(async (req,res) => {
    if (!config.MAIL_ENABLED) return res.status(409).json({ message: 'Email notifications are disabled.' });
    const msg = await ContactMessage.findOneAndUpdate(
      { _id: id.parse(req.params.id), mailStatus: { $in: ['failed','disabled',null] } },
      { $set: { mailStatus: 'queued', mailAttempts: 0, nextMailAttemptAt: new Date() }, $unset: { mailLeaseId: 1, mailLeaseUntil: 1 } },
      { returnDocument: 'after' },
    );
    if (!msg) return res.status(409).json({ message: 'This message is not eligible for retry.' });
    res.json({ message: 'Notification queued.' });
  }));
  adminRouter.delete('/messages/:id', asyncRoute(async (req,res) => {
    const message = await ContactMessage.findOneAndDelete({ _id: id.parse(req.params.id), mailStatus: { $ne: 'sending' } });
    if (!message) return res.status(409).json({ message: 'Message is unavailable or its notification is being sent.' });
    res.json({ message: 'Message deleted.' });
  }));
  adminRouter.put('/profile', asyncRoute(async (req,res) => {
    const data = profileInput.parse(req.body);
    res.json(await Profile.findOneAndUpdate({}, { $set: data }, { upsert: true, returnDocument: 'after', runValidators: true }));
  }));
  app.use('/api/admin', adminRouter);
  app.use('/api', notFound);
  if (existsSync(resolve(clientDir, 'index.html'))) {
    app.use(express.static(clientDir, { index: false, maxAge: '1h' }));
    app.get('*', (_req, res) => res.sendFile(resolve(clientDir, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } }));
  }
  app.use(notFound);
  app.use(errorHandler);
  return app;
}

// ---------- Vercel entry ----------
// Vercel `app.listen` nahi chalata, wo default export maangta hai. Ye handler pehli request par
// config padhta hai, MongoDB connect karta hai aur app bana leta hai; agli requests me wahi app use hoti hai.
// (Local par `npm run dev` / `npm start` pehle ki tarah index.ts se hi chalta hai.)
let booting: Promise<ReturnType<typeof createApp>> | undefined;
function getApp() {
  if (!booting) {
    booting = (async () => {
      const config = readConfig();
      await connectDB(config.MONGODB_URI);
      return createApp(config);
    })();
    booting.catch(() => { booting = undefined; }); // fail ho to agli request dobara try kare
  }
  return booting;
}

export default async function handler(req: Request, res: Response) {
  try {
    const app = await getApp();
    return app(req, res);
  } catch (error) {
    console.error('Startup failed:', (error as Error)?.name || 'Error', (error as Error)?.message || '');
    res.status(500).json({ message: 'Server is unavailable.' });
  }
}
