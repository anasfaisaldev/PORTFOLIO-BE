import mongoose, { Schema } from 'mongoose';

const projectSchema = new Schema({
  title: { type: String, required: true, trim: true, maxlength: 100 },
  slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
  category: { type: String, required: true, maxlength: 80 },
  description: { type: String, required: true, maxlength: 1500 },
  stack: { type: [String], default: [] },
  liveUrl: { type: String, default: '' }, githubUrl: { type: String, default: '' },
  featured: { type: Boolean, default: false }, order: { type: Number, default: 0 },
}, { timestamps: true });
projectSchema.index({ featured: -1, order: 1, createdAt: -1 });

export const MAIL_STATES = ['disabled','queued','sending','sent','failed'] as const;
const messageSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 100 },
  email: { type: String, required: true, lowercase: true, trim: true, maxlength: 200 },
  message: { type: String, required: true, maxlength: 3000 },
  read: { type: Boolean, default: false },
  requestId: { type: String, unique: true, sparse: true },
  mailStatus: { type: String, enum: MAIL_STATES, default: 'disabled' },
  mailAttempts: { type: Number, default: 0 },
  nextMailAttemptAt: Date, mailLeaseUntil: Date, mailSentAt: Date, mailLeaseId: String,
}, { timestamps: true });
messageSchema.index({ createdAt: -1 });
messageSchema.index({ read: 1, createdAt: -1 });
messageSchema.index({ mailStatus: 1, nextMailAttemptAt: 1 });
messageSchema.index({ mailStatus: 1, mailLeaseUntil: 1 });

const adminSchema = new Schema({
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  passwordHash: { type: String, required: true, select: false },
}, { timestamps: true });
const sessionSchema = new Schema({
  adminId: { type: Schema.Types.ObjectId, ref: 'Admin', required: true, index: true },
  tokenHash: { type: String, required: true, unique: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
});
const profileSchema = new Schema({
  name: { type: String, required: true, maxlength: 100 },
  role: { type: String, required: true, maxlength: 100 },
  location: { type: String, required: true, maxlength: 100 },
  summary: { type: String, required: true, maxlength: 1000 },
}, { timestamps: true });

export const Project = mongoose.model('Project', projectSchema);
export const ContactMessage = mongoose.model('ContactMessage', messageSchema);
export const Admin = mongoose.model('Admin', adminSchema);
export const AdminSession = mongoose.model('AdminSession', sessionSchema);
export const Profile = mongoose.model('Profile', profileSchema);
