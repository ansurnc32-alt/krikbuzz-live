import ChatRate from '../models/ChatRate.js';
import ChatMessage from '../models/ChatMessage.js';
import { moderateChat } from './ai.js';
import { publishEvent } from './liveFeed.js';

export async function reserveChatSlot(userId, now = Date.now()) {
  const cutoff = new Date(now - 10000);
  const recent = { $filter: { input: { $ifNull: ['$timestamps', []] }, as: 'time', cond: { $gt: ['$$time', cutoff] } } };
  const doc = await ChatRate.findOneAndUpdate({ _id: userId }, [{ $set: {
    allowed: { $lt: [{ $size: recent }, 5] },
    timestamps: { $cond: [{ $lt: [{ $size: recent }, 5] }, { $concatArrays: [recent, [new Date(now)]] }, recent] },
  } }], { upsert: true, new: true, setDefaultsOnInsert: true });
  return doc.allowed;
}

export function withinChatLimit(timestamps, now = Date.now()) {
  return timestamps.filter((timestamp) => Number(timestamp) > now - 10000).length < 5;
}

export async function acceptChat({ matchId, user, text, moderator = moderateChat, reserveSlot = reserveChatSlot, persist = (data) => ChatMessage.create(data), broadcast = publishEvent }) {
  if (!await reserveSlot(user.userId)) throw Object.assign(new Error('Rate limit exceeded'), { status: 429 });
  let allowed;
  try { allowed = await moderator(text); } catch { throw Object.assign(new Error('Moderation unavailable'), { status: 503 }); }
  if (!allowed) throw Object.assign(new Error('Message rejected by moderation'), { status: 422 });
  const message = await persist({ match: matchId, user: user.userId, name: user.name, text });
  const result = typeof message.toObject === 'function' ? message.toObject() : message;
  broadcast(matchId, { type: 'chat', message: result });
  return result;
}
