import 'dotenv/config';import bcrypt from 'bcryptjs';import {connectDB} from './config/db.js';import {Admin,AdminSession,Project,Profile} from './models.js';
import mongoose from 'mongoose';
import {defaultProfile} from './defaults.js';
const projects=[{title:'Zindani',slug:'zindani',category:'Commerce / Full stack',description:'A full-stack fragrance e-commerce store with browsing, cart, cash-on-delivery checkout, JWT authentication and admin product management.',stack:['React','Node.js','Express.js','MongoDB','JWT'],liveUrl:'https://zindani-offical.vercel.app/',featured:true,order:1},{title:'HCM Lite',slug:'hcm-lite',category:'People / Full stack',description:'A human capital management system where administrators manage employee records through a centralized dashboard with JWT authentication and role-based access.',stack:['React','Node.js','Express.js','MongoDB','JWT'],liveUrl:'https://fe-hcm-lite.vercel.app/',featured:true,order:2},{title:'Personal Portfolio Website',slug:'personal-portfolio',category:'Frontend / Web',description:'A responsive portfolio website presenting web projects and technical capabilities.',stack:['HTML5','CSS3','JavaScript','Bootstrap'],liveUrl:'https://muhammad-anas-ma.netlify.app/',order:3},{title:'Interactive To-Do List',slug:'todo-list',category:'JavaScript / Experiment',description:'Create, update, filter and delete tasks with state persisted across browser sessions.',stack:['JavaScript ES6+','LocalStorage'],order:4},{title:'Dynamic Web Calculator',slug:'calculator',category:'JavaScript / Experiment',description:'A responsive calculator with input validation for edge cases.',stack:['HTML5','CSS3','JavaScript'],order:5}];
const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !password || password.length < 12 || Buffer.byteLength(password) > 72 || password === 'change-this-before-deploying') {
  throw new Error('Set a valid ADMIN_EMAIL and a unique ADMIN_PASSWORD of at least 12 characters (maximum 72 UTF-8 bytes).');
}
try {
  await connectDB();
  const existing = await Admin.findOne({ email });
  if (!existing) {
    await Admin.create({ email, passwordHash: await bcrypt.hash(password, 12) });
    console.log('Admin account created.');
  } else if (process.argv.includes('--reset-password')) {
    await Admin.updateOne({ _id: existing._id }, { $set: { passwordHash: await bcrypt.hash(password, 12) } });
    await AdminSession.deleteMany({ adminId: existing._id });
    console.log('Admin password changed; existing sessions revoked.');
  } else {
    console.log('Admin already exists; password left unchanged.');
  }
  for (const project of projects) {
    await Project.updateOne({ slug: project.slug }, { $setOnInsert: project }, { upsert: true });
  }
  await Profile.updateOne({}, { $setOnInsert: defaultProfile }, { upsert: true });
  console.log('Seed complete. Existing project and profile edits were preserved.');
} finally {
  await mongoose.disconnect();
}
