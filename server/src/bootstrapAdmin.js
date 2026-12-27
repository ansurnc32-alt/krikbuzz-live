import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import User from './models/User.js';

const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
if (!email || !password || password.length < 12) throw new Error('ADMIN_EMAIL and ADMIN_PASSWORD (at least 12 characters) are required');
if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not configured');

await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, family: 4 });
try {
  const existing = await User.findOne({ role: 'Admin' }).select('_id').lean();
  if (existing) throw new Error('Admin bootstrap has already been used');
  const foundEmail = await User.findOne({ email }).select('_id').lean();
  if (foundEmail) throw new Error('ADMIN_EMAIL already belongs to an account');
  await User.create({ name: 'Krikbuzz Administrator', email, password: await bcrypt.hash(password, 12), role: 'Admin' });
  console.log('Initial Admin account created. Remove bootstrap credentials from the environment.');
} finally { await mongoose.disconnect(); }
