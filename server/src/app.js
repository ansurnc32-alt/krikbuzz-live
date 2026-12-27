import express from 'express';
import authRoutes from './routes/auth.js';
import matchRoutes from './routes/matches.js';

const app = express();
const allowedOrigins = (process.env.CORS_ORIGIN || '').split(',').map((origin) => origin.trim()).filter(Boolean);
app.use((request, response, next) => {
  const origin = request.get('origin');
  if (origin && allowedOrigins.includes(origin)) {
    response.set('Access-Control-Allow-Origin', origin);
    response.set('Vary', 'Origin');
    response.set('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    response.set('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  }
  if (request.method === 'OPTIONS') return origin && allowedOrigins.includes(origin) ? response.sendStatus(204) : response.sendStatus(403);
  if (origin && allowedOrigins.length && !allowedOrigins.includes(origin)) return response.status(403).json({ error: 'Origin not allowed' });
  return next();
});
app.use(express.json({ limit: '10kb' }));
app.get('/api/health', (_request, response) => response.json({ status: 'ok' }));
app.use('/api/auth', authRoutes);
app.use('/api/matches', matchRoutes);
app.use((error, _request, response, _next) => {
  if (error instanceof SyntaxError && 'body' in error) return response.status(400).json({ error: 'Invalid JSON body' });
  if (Number.isInteger(error?.status) && error.status >= 400 && error.status < 600) {
    return response.status(error.status).json({ error: error.message || 'Request failed' });
  }
  console.error('Request failed:', error.name || 'Error');
  return response.status(500).json({ error: 'Internal server error' });
});

export default app;
