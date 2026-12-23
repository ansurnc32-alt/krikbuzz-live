const subscribers = new Map();

export function publishBall(ball) {
  for (const subscriber of subscribers.get(ball.match) ?? []) {
    if (subscriber.replaying) subscriber.pending.push(ball);
    else if (subscriber.socket.readyState === 1) subscriber.socket.send(JSON.stringify({ type: 'ball', ...ball }));
  }
}

export function publishEvent(matchId, event) {
  for (const subscriber of subscribers.get(matchId) ?? []) {
    if (subscriber.replaying) subscriber.pending.push(event);
    else if (subscriber.socket.readyState === 1) subscriber.socket.send(JSON.stringify(event));
  }
}

export function subscribe(socket, matchId, replay) {
  const subscriber = { socket, replaying: true, pending: [] };
  const group = subscribers.get(matchId) ?? new Set();
  group.add(subscriber);
  subscribers.set(matchId, group);
  socket.on('close', () => {
    group.delete(subscriber);
    if (!group.size) subscribers.delete(matchId);
  });
  socket.on('error', () => socket.close());

  void (async () => {
    try {
      const history = await replay();
      const sent = new Set();
      const send = (ball) => {
        if (ball.type) { if (socket.readyState === 1) socket.send(JSON.stringify(ball)); return; }
        if (!sent.has(ball.seq) && socket.readyState === 1) {
          socket.send(JSON.stringify({ type: 'ball', ...ball }));
          sent.add(ball.seq);
        }
      };
      for (const ball of history) send(ball);
      subscriber.pending.sort((a, b) => a.seq - b.seq).forEach(send);
      subscriber.replaying = false;
      subscriber.pending.length = 0;
    } catch {
      socket.close(1011, 'Replay failed');
    }
  })();
}
