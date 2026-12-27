export function scoreDelivery(delivery, match) {
  if (match.status === 'completed' || (match.wickets ?? 0) >= 10) {
    throw Object.assign(new Error('Innings is already completed'), { status: 409 });
  }
  const legal = delivery.legal ?? !['wide', 'no-ball'].includes(delivery.extraType);
  const totalRuns = (delivery.runs ?? 0) + (delivery.extras ?? 0);
  const baseLegalBalls = match.legalBalls ?? 0;
  const legalBalls = baseLegalBalls + Number(legal);
  const score = (match.score ?? 0) + totalRuns;
  const wickets = Math.min(10, (match.wickets ?? 0) + Number(Boolean(delivery.wicket)));
  const completed = wickets >= 10;
  return {
    legal,
    totalRuns,
    legalBalls,
    score,
    wickets,
    completed,
    runRate: legalBalls ? Number((score / (legalBalls / 6)).toFixed(2)) : 0,
    over: Math.floor(baseLegalBalls / 6),
    ball: (baseLegalBalls % 6) + 1,
  };
}
