import { Router } from 'express';
import bcrypt from 'bcryptjs';
import User from '../models/User.js';
import { signToken } from '../middleware/auth.js';

const router = Router();
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const publicUser = (user) => ({ id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt, updatedAt: user.updatedAt });
const fail = (response, status, error) => response.status(status).json({ error });

router.post('/signup', async (request, response) => {
  const { name, email, password } = request.body ?? {};
  if (typeof name !== 'string' || !name.trim() || name.trim().length > 100 || typeof email !== 'string' || !emailPattern.test(email.trim()) || typeof password !== 'string' || password.length < 8 || password.length > 72) {
    return fail(response, 400, 'Name, valid email, and password (8–72 characters) are required');
  }
  const normalizedEmail = email.trim().toLowerCase();
  try {
    const passwordHash = await bcrypt.hash(password, 12);
    const user = await User.create({ name: name.trim(), email: normalizedEmail, password: passwordHash });
    return response.status(201).json({ token: signToken(user), user: publicUser(user) });
  } catch (error) {
    if (error?.code === 11000) return fail(response, 409, 'An account with that email already exists');
    throw error;
  }
});

router.post('/login', async (request, response) => {
  const { email, password } = request.body ?? {};
  if (typeof email !== 'string' || typeof password !== 'string') return fail(response, 400, 'Email and password are required');
  const user = await User.findOne({ email: email.trim().toLowerCase() }).select('+password');
  const valid = await bcrypt.compare(password, user?.password ?? '$2a$12$invalidhashpadding...........................................');
  if (!user || !valid) return fail(response, 401, 'Invalid email or password');
  return response.json({ token: signToken(user), user: publicUser(user) });
});

export default router;
