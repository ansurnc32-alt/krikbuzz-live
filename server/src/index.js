import mongoose from 'mongoose';
import app from './app.js';
import { createServer } from 'node:http';
import { attachWebSocket } from './websocket.js';
import { classifyStartupError, codesOf, validateMongoUri } from './config/startupDiagnostics.js';

const port = Number(process.env.PORT) || 3000;

let startupStage = 'config';
try {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not configured');
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not configured');
  validateMongoUri(process.env.MONGODB_URI);
  startupStage = 'connect';
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000, family: 4 });
  startupStage = 'listen';
  const server = createServer(app);
  attachWebSocket(server);
  server.listen(port, () => console.log(`Krikbuzz Live API listening on port ${port}`));
} catch (error) {
  const codes = codesOf(error);
  console.error(`Server startup failed: ${classifyStartupError(error, startupStage)} error${codes.length ? ` (${codes.join(', ')})` : ''}. Check the corresponding local configuration or MongoDB Atlas setting.`);
  process.exitCode = 1;
}
