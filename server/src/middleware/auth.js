import { createHmac, timingSafeEqual } from 'node:crypto';

export function signToken(user) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not configured');
  const now = Math.floor(Date.now() / 1000);
  const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: user.id, role: user.role, iat: now, exp: now + 3600 })}`;
  const signature = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function authenticate(request, response, next) {
  const token = request.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return response.status(401).json({ error: 'Authentication required' });
  try {
    request.auth = verifyToken(token);
    next();
  } catch {
    response.status(401).json({ error: 'Invalid or expired token' });
  }
}

export function verifyToken(token) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not configured');
  const [header, payload, signature, extra] = token.split('.');
  if (!header || !payload || !signature || extra || JSON.parse(Buffer.from(header, 'base64url')).alg !== 'HS256') throw new Error('Invalid token');
  const expected = createHmac('sha256', secret).update(`${header}.${payload}`).digest();
  const received = Buffer.from(signature, 'base64url');
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) throw new Error('Invalid token');
  const claims = JSON.parse(Buffer.from(payload, 'base64url'));
  if (!claims.sub || !Number.isInteger(claims.exp) || claims.exp <= Math.floor(Date.now() / 1000)) throw new Error('Invalid token');
  return { userId: claims.sub, role: claims.role };
}

export function requireRole(...roles) {
  return (request, response, next) => request.auth && roles.includes(request.auth.role)
    ? next()
    : response.status(request.auth ? 403 : 401).json({ error: request.auth ? 'Forbidden' : 'Authentication required' });
}
