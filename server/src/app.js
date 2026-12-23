import express from 'express';
import authRoutes from './routes/auth.js';
import matchRoutes from './routes/matches.js';

const app = express();
app.use(express.json({ limit: '10kb' }));
app.get('/api/health', (_request, response) => response.json({ status: 'ok' }));
app.use('/api/auth', authRoutes);
app.use('/api/matches', matchRoutes);
app.use((error, _request, response, _next) => {
  if (error instanceof SyntaxError && 'body' in error) return response.status(400).json({ error: 'Invalid JSON body' });
  console.error('Request failed:', error.message);
  return response.status(500).json({ error: 'Internal server error' });
});

export default app;
