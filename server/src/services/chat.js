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

export async function acceptChat({ matchId, user, text, moderator = moderateChat }) {
  if (!await reserveChatSlot(user.userId)) throw Object.assign(new Error('Rate limit exceeded'), { status: 429 });
  let allowed;
  try { allowed = await moderator(text); } catch { throw Object.assign(new Error('Moderation unavailable'), { status: 503 }); }
  if (!allowed) throw Object.assign(new Error('Message rejected by moderation'), { status: 422 });
  const message = await ChatMessage.create({ match: matchId, user: user.userId, name: user.name, text });
  const result = message.toObject();
  publishEvent(matchId, { type: 'chat', message: result });
  return result;
}
