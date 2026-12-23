import mongoose from 'mongoose';
import app from './app.js';
import { createServer } from 'node:http';
import { attachWebSocket } from './websocket.js';

const port = Number(process.env.PORT) || 3000;

try {
  if (!process.env.MONGODB_URI) throw new Error('MONGODB_URI is not configured');
  if (!process.env.JWT_SECRET) throw new Error('JWT_SECRET is not configured');
  await mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 10000 });
  const server = createServer(app);
  attachWebSocket(server);
  server.listen(port, () => console.log(`Krikbuzz Live API listening on port ${port}`));
} catch (error) {
  console.error(`Server startup failed: ${error.message}`);
  process.exitCode = 1;
}
