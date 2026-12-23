export function scoreDelivery(delivery, match) {
  const legal = delivery.legal ?? !['wide', 'no-ball'].includes(delivery.extraType);
  const totalRuns = (delivery.runs ?? 0) + (delivery.extras ?? 0);
  const legalBalls = match.legalBalls + Number(legal);
  const score = match.score + totalRuns;
  const wickets = match.wickets + Number(Boolean(delivery.wicket));
  return {
    legal,
    totalRuns,
    legalBalls,
    score,
    wickets,
    runRate: legalBalls ? Number((score / (legalBalls / 6)).toFixed(2)) : 0,
    over: Math.floor(match.legalBalls / 6),
    ball: legal ? (match.legalBalls % 6) + 1 : (match.legalBalls % 6) + 1,
  };
}
