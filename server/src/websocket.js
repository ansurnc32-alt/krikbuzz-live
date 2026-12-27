import { WebSocketServer } from 'ws';
import Match from './models/Match.js';
import Ball from './models/Ball.js';
import { subscribe } from './services/liveFeed.js';
import { verifyToken } from './middleware/auth.js';

export function attachWebSocket(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  const allowedOrigins = (process.env.CORS_ORIGIN || '').split(',').map((origin) => origin.trim()).filter(Boolean);
  server.on('upgrade', async (request, socket, head) => {
    let url;
    try { url = new URL(request.url, 'http://localhost'); } catch { socket.destroy(); return; }
    if (url.pathname !== '/ws') { socket.destroy(); return; }
    if (request.headers.origin && allowedOrigins.length && !allowedOrigins.includes(request.headers.origin)) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    const matchId = url.searchParams.get('matchId');
    const sinceRaw = url.searchParams.get('since') ?? '0';
    const since = Number(sinceRaw);
    if (!matchId || matchId.length > 100 || !Number.isSafeInteger(since) || since < 0 || url.searchParams.getAll('matchId').length !== 1) { socket.write('HTTP/1.1 400 Bad Request\r\n\r\n'); socket.destroy(); return; }
    const authorization = request.headers.authorization;
    if (authorization) {
      try { if (!/^Bearer\s+/.test(authorization)) throw new Error(); verifyToken(authorization.replace(/^Bearer\s+/i, '')); }
      catch { socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n'); socket.destroy(); return; }
    }
    try {
      if (!await Match.exists({ _id: matchId })) { socket.write('HTTP/1.1 404 Not Found\r\n\r\n'); socket.destroy(); return; }
    } catch { socket.destroy(); return; }
    wss.handleUpgrade(request, socket, head, (client) => {
      subscribe(client, matchId, () => Ball.find({ match: matchId, seq: { $gt: since } }).sort({ seq: 1 }).lean());
    });
  });
  return wss;
}
