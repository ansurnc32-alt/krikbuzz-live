const unavailable = 'That information is unavailable from the stored match data.';

export function answerFromMatchData(question, match, balls) {
  const q = question.toLowerCase();
  if (/top scorer|most runs|leading batter/.test(q)) {
    const totals = new Map();
    for (const ball of balls) totals.set(ball.batter, (totals.get(ball.batter) ?? 0) + ball.runs);
    const leader = [...totals].sort((a, b) => b[1] - a[1])[0];
    return leader ? `${leader[0]} is the top scorer with ${leader[1]} batter runs.` : unavailable;
  }
  if (/leading wicket.?taker|most wickets|top bowler/.test(q)) {
    const totals = new Map();
    for (const ball of balls) if (ball.wicket) totals.set(ball.bowler, (totals.get(ball.bowler) ?? 0) + 1);
    const leader = [...totals].sort((a, b) => b[1] - a[1])[0];
    return leader ? `${leader[0]} leads the wicket-takers with ${leader[1]} wickets.` : unavailable;
  }
  if (/wicket/.test(q)) return `The current score is ${match.score}/${match.wickets}.`;
  if (/score|run rate|runs/.test(q)) return `The current score is ${match.score}/${match.wickets} after ${match.legalBalls} legal balls (run rate ${match.runRate}).`;
  return unavailable;
}
