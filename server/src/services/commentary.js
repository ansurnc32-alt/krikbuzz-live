import Ball from '../models/Ball.js';
import { askGemini } from './ai.js';
import { publishEvent } from './liveFeed.js';

export async function generateCommentary(ball, provider = askGemini, persist = (id, commentary) => Ball.updateOne({ _id: id }, { $set: { commentary } }), broadcast = publishEvent) {
  try {
    const text = await provider(`Write one concise factual cricket commentary line using only these delivery fields: ${JSON.stringify({ batter: ball.batter, bowler: ball.bowler, runs: ball.runs, extras: ball.extras, extraType: ball.extraType, wicket: ball.wicket, wicketType: ball.wicketType, dismissedBatter: ball.dismissedBatter })}. If detail is absent, do not add it.`);
    const commentary = text.replace(/[\r\n]+/g, ' ').slice(0, 240);
    await persist(ball._id, commentary);
    broadcast(ball.match, { type: 'commentary', seq: ball.seq, commentary });
  } catch (error) {
    console.error(`Commentary generation failed for sequence ${ball.seq}: ${error.message}`);
  }
}
