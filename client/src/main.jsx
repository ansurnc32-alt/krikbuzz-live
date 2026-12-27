import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import './arena.css';

const apiBase = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');
const websocketBase = import.meta.env.VITE_WS_URL || `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
const APIError = class extends Error { constructor(message, status) { super(message); this.status = status; } };
async function api(path, options = {}) {
  const token = localStorage.getItem('krikbuzz-token');
  let response;
  try {
    response = await fetch(`${apiBase}/api${path}`, { ...options, headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...options.headers } });
  } catch { throw new APIError('The match service is unreachable. Check your connection and try again.'); }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new APIError(data.error || `Request failed (${response.status})`, response.status);
  return data;
}

const NAV = [
  ['commentary', 'Commentary'], ['scorecard', 'Scorecard'], ['predictions', 'Predictions'], ['leaderboard', 'Leaderboard'], ['chat', 'Fan chat'],
];
const ballTotal = (ball) => (Number(ball.runs) || 0) + (Number(ball.extras) || 0);
const displayOvers = (legalBalls = 0) => `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;

function ballTone(ball) {
  if (ball.wicket) return 'wicket';
  if (ball.extraType) return 'extra';
  if (ball.runs === 4 || ball.runs === 6) return 'boundary';
  return '';
}

function scoreBatters(balls) {
  const rows = new Map();
  for (const ball of balls) {
    const row = rows.get(ball.batter) || { name: ball.batter, runs: 0, fours: 0, sixes: 0, dismissals: 0 };
    row.runs += Number(ball.runs) || 0;
    if (ball.runs === 4) row.fours += 1;
    if (ball.runs === 6) row.sixes += 1;
    if (ball.wicket && ball.dismissedBatter === ball.batter) row.dismissals += 1;
    rows.set(ball.batter, row);
  }
  return [...rows.values()];
}

function scoreBowlers(balls) {
  const rows = new Map();
  for (const ball of balls) {
    const row = rows.get(ball.bowler) || { name: ball.bowler, legal: 0, conceded: 0, wickets: 0 };
    row.legal += Number(Boolean(ball.legal));
    const byes = ['bye', 'leg-bye'].includes(ball.extraType);
    row.conceded += (Number(ball.runs) || 0) + (byes ? 0 : Number(ball.extras) || 0);
    if (ball.wicket && !['run out', 'retired hurt', 'obstructing the field'].includes(String(ball.wicketType).toLowerCase())) row.wickets += 1;
    rows.set(ball.bowler, row);
  }
  return [...rows.values()];
}

function Brand({ variant = 'header' }) { return <a className={`brand brand-${variant}`} href="#top" aria-label="Krikbuzz Live home"><img className={`brand-logo brand-logo-${variant}`} src="/krikbuzz-logo-full.png" alt="Krikbuzz Live" /></a>; }

function Header({ user, onAccount }) {
  return <header className="site-header"><div className="header-inner"><Brand /><div className="header-center"><span className="header-kicker">THE MATCH, IN REAL TIME</span></div><button className="account-button" onClick={onAccount} aria-label={user ? `Account: ${user.name}` : 'Sign in or create account'}><span className="avatar">{user?.name?.[0]?.toUpperCase() || '◎'}</span><span className="account-copy">{user ? <><b>{user.name}</b><small>{user.role}</small></> : <><b>Fan account</b><small>Sign in / Join</small></>}</span><span className="account-chevron" aria-hidden="true">⌄</span></button></div></header>;
}

function ConnectionBadge({ state }) {
  const labels = { connected: 'LIVE CONNECTION', connecting: 'CONNECTING', reconnecting: 'RECONNECTING', disconnected: 'OFFLINE' };
  return <span className={`connection connection-${state}`}><i />{labels[state]}</span>;
}

function ScoreHero({ match, liveState, balls, isDemo }) {
  const teams = match.teams || [];
  const positions = Array.from({ length: 6 }, (_, index) => balls.filter((ball) => ball.ball === index + 1).at(-1));
  const latest = balls.at(-1);
  return <section className="match-hero" aria-label="Current match score">
    <div className="stadium-lights" aria-hidden="true"><i /><i /></div><div className="stadium-lines" aria-hidden="true" /><div className="pitch-glow" aria-hidden="true" />
    <div className="hero-topline"><div className="live-flag"><i />{match.status === 'live' ? 'LIVE MATCH' : String(match.status || 'MATCH').toUpperCase()}</div><div className="hero-top-right"><span className="series-label">KRICKBUZZ MATCH CENTRE</span><ConnectionBadge state={liveState} /></div></div>
    {isDemo && <><div className="player-art player-left"><img src="/arena/demo-ari-cole.svg" alt="Ari Cole, fictional Harbor Hawks demo batter" /><span>ARI COLE <small>DEMO SQUAD · BATTER</small></span></div><div className="player-art player-right"><img src="/arena/demo-nia-hart.svg" alt="Nia Hart, fictional Valley Vipers demo bowler" /><span>NIA HART <small>DEMO SQUAD · BOWLER</small></span></div></>}
    <div className="match-title-row"><div className="matchup"><div className="team-crest" aria-hidden="true">{teams[0]?.shortName?.slice(0, 3) || 'T1'}</div><div><p className="eyebrow light">{isDemo ? 'FICTIONAL DEMO MATCH' : 'LIVE CRICKET'}</p><h1>{teams.length ? <>{teams[0].name} <span>vs</span> {teams[1].name}</> : 'Match centre'}</h1><p className="match-subtitle">{match.currentInnings ? `Innings ${match.currentInnings}` : 'Match information'}<span className="title-dot">·</span>{latest ? `Latest delivery ${latest.over}.{latest.ball}` : 'Waiting for play to begin'}</p></div><div className="team-crest away" aria-hidden="true">{teams[1]?.shortName?.slice(0, 3) || 'T2'}</div></div><div className="innings-chip">INNINGS <b>{match.currentInnings || 1}</b></div></div>
    <div className="broadcast-score"><div className="broadcast-team"><span>{teams[0]?.shortName || '—'}</span><small>{teams[0]?.name || 'Batting side'}</small></div><div className="score-block"><div className="score-number">{match.score ?? 0}<span>/</span>{match.wickets ?? 0}</div><div className="score-caption">RUNS / WICKETS</div></div><div className="broadcast-team away"><span>{teams[1]?.shortName || '—'}</span><small>{teams[1]?.name || 'Bowling side'}</small></div></div>
    <div className="hero-score-row"><div className="score-stat"><span>OVERS</span><b>{displayOvers(match.legalBalls || 0)}</b><small>legal deliveries</small></div><div className="score-stat"><span>RUN RATE</span><b>{Number(match.runRate || 0).toFixed(2)}</b><small>runs per over</small></div><div className="score-stat partnership"><span>PARTNERSHIP</span><b>—</b><small>not provided by match data</small></div>
      <div className="over-display"><div className="over-label"><span>OVER PROGRESSION</span><b>{latest ? `OVER ${latest.over + 1}` : 'CURRENT OVER'}</b></div><div className="over-balls">{positions.map((ball, index) => <span key={index} className={`ball-chip ${ball ? ballTone(ball) : 'unbowled'}`} title={ball ? `Over ${ball.over + 1}, delivery ${index + 1}` : `Delivery ${index + 1} not bowled`}>{ball ? ball.wicket ? 'W' : ball.extraType ? (ball.extraType === 'wide' ? 'Wd' : ball.extraType === 'no-ball' ? 'Nb' : ballTotal(ball)) : ballTotal(ball) : index + 1}</span>)}</div></div>
    </div>
  </section>;
}

function LoadingStage({ label = 'Loading match data' }) {
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false);
  const [videoFailed, setVideoFailed] = useState(false);
  useEffect(() => { const query = window.matchMedia?.('(prefers-reduced-motion: reduce)'); if (!query) return undefined; const update = () => setReducedMotion(query.matches); query.addEventListener?.('change', update); return () => query.removeEventListener?.('change', update); }, []);
  return <section className="arena-loader" role="status" aria-live="polite"><div className="loader-video-wrap">{!videoFailed ? <video className="loader-video" src="/arena/krikbuzz-loader.mp4" muted playsInline loop autoPlay={!reducedMotion} preload="metadata" aria-hidden="true" onLoadedData={(event) => { if (reducedMotion) event.currentTarget.pause(); }} onError={() => setVideoFailed(true)} /> : <span className="loader-static-mark" aria-hidden="true">K</span>}</div><span className="loader-brand">KRiKBUZZ <b>LIVE</b></span><span className="loader-status">{label}</span></section>;
}

function MatchPicker({ matches, value, onChange }) {
  return <label className="match-picker"><span>FOLLOWING</span><select value={value} onChange={(event) => onChange(event.target.value)} aria-label="Choose match">{matches.map((item) => <option key={item._id} value={item._id}>{item.teams?.map((team) => team.shortName).join(' · ') || item._id}</option>)}</select></label>;
}

function SectionNav({ active, onChange }) {
  return <nav className="section-nav" aria-label="Match sections">{NAV.map(([key, label]) => <button key={key} className={active === key ? 'active' : ''} aria-current={active === key ? 'page' : undefined} onClick={() => onChange(key)}>{label}{key === 'chat' && <span className="nav-live-dot" />}</button>)}</nav>;
}

function CommentaryPanel({ balls, loading, error }) {
  const recent = [...balls].reverse();
  return <section className="panel" aria-labelledby="commentary-heading"><div className="panel-head"><div><span className="panel-index">01 / LIVE FEED</span><h2 id="commentary-heading">Ball by ball</h2></div><span className="panel-note">Newest first</span></div>
    {error ? <StateBox title="Commentary unavailable" detail={error} /> : loading ? <StateBox title="Loading the feed" detail="Fetching saved deliveries from the match." loading /> : recent.length ? <div className="delivery-list">{recent.map((ball) => <article key={ball._id || ball.seq} className={`delivery-row ${ballTone(ball)}`}><div className="delivery-over"><span>{ball.over}.{ball.ball}</span><small>#{ball.seq}</small></div><div className="delivery-copy"><p>{ball.commentary || <><b>{ball.bowler}</b> to <b>{ball.batter}</b></>}</p><small>{ball.extraType ? `${ball.extraType}${ball.extras ? ` · ${ball.extras} extra${ball.extras === 1 ? '' : 's'}` : ''}` : ball.wicket ? (ball.wicketType || 'Wicket') : 'Delivery'}</small></div><div className="delivery-result">{ball.wicket ? <span className="result-pill wicket">W</span> : <span className={`result-pill ${ballTone(ball)}`}>{ballTotal(ball)}{ball.extraType ? 'E' : ''}</span>}</div></article>)}</div> : <StateBox title="No deliveries yet" detail="Saved ball-by-ball commentary will appear here when the match begins." />}
  </section>;
}

function ScorecardPanel({ balls, match }) {
  const innings = balls.filter((ball) => !match.currentInnings || ball.innings === match.currentInnings);
  const batters = scoreBatters(innings); const bowlers = scoreBowlers(innings);
  return <section className="panel"><div className="panel-head"><div><span className="panel-index">02 / INNINGS DATA</span><h2>Scorecard</h2></div><span className="panel-note">Innings {match.currentInnings || 1}</span></div>
    <ScoreTable title="Batting" headers={['Batter', 'R', '4s', '6s']} rows={batters.map((row) => [row.name, row.runs, row.fours, row.sixes])} empty="Batter figures appear after deliveries are recorded." />
    <ScoreTable title="Bowling" headers={['Bowler', 'Overs', 'Runs', 'W']} rows={bowlers.map((row) => [row.name, displayOvers(row.legal), row.conceded, row.wickets])} empty="Bowler figures appear after deliveries are recorded." />
    <p className="data-caveat">Figures are calculated from stored deliveries. Batter balls faced and extras breakdown are not currently exposed by the API.</p>
  </section>;
}

function ScoreTable({ title, headers, rows, empty }) {
  return <div className="score-table-wrap"><h3>{title}</h3><table className="score-table"><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.length ? rows.map((row, i) => <tr key={`${row[0]}-${i}`}>{row.map((cell, j) => j === 0 ? <th scope="row" key={j}>{cell}</th> : <td key={j}>{cell}</td>)}</tr>) : <tr><td colSpan={headers.length} className="table-empty">{empty}</td></tr>}</tbody></table></div>;
}

function PredictionsPanel({ match, balls, user, leaderboard, prediction, onSubmit, busy, feedback, onLeaderboard }) {
  const [bucket, setBucket] = useState('6-10');
  const currentOver = Math.floor((match.legalBalls || 0) / 6);
  const locked = match.status === 'completed' || balls.some((ball) => ball.innings === (match.currentInnings || 1) && ball.over === currentOver);
  return <section className="panel"><div className="panel-head"><div><span className="panel-index">03 / READ THE GAME</span><h2>Over predictions</h2></div><span className="panel-note">10 pts exact · 3 pts adjacent</span></div>
    <div className="prediction-target"><span>TARGET OVER</span><b>Over {currentOver + 1}</b><small>One entry per fan, per over</small></div>
    {!user ? <StateBox title="Sign in to predict" detail="Predictions are available to authenticated Fans." /> : user.role !== 'Fan' ? <StateBox title="Fan predictions" detail="Only Fan accounts can submit predictions." /> : prediction ? <div className="prediction-saved" role="status"><span className="saved-check">✓</span><div><b>Your prediction is on the board</b><small>Over {prediction.over + 1} · {prediction.bucket}</small></div><span className="pending-tag">{prediction.scored ? `${prediction.points} PTS` : 'PENDING'}</span></div> : locked ? <StateBox title="This over is locked" detail="Predictions close when the first legal ball of an over begins." /> : <form className="prediction-form" onSubmit={(event) => { event.preventDefault(); onSubmit({ innings: match.currentInnings || 1, over: currentOver, bucket }); }}><fieldset><legend>How many runs in the over?</legend><div className="bucket-options">{['0-5', '6-10', '11+'].map((item) => <label key={item} className={bucket === item ? 'chosen' : ''}><input type="radio" name="run-bucket" value={item} checked={bucket === item} onChange={() => setBucket(item)} /><span>{item}</span></label>)}</div></fieldset><button className="primary-button" disabled={busy}>{busy ? 'Submitting…' : 'Lock in prediction'}<span aria-hidden="true">↗</span></button>{feedback && <p className="form-feedback" role="status">{feedback}</p>}</form>}
    <div className="panel-subhead"><h3>Leaderboard</h3><button className="text-button" onClick={onLeaderboard}>Refresh ↻</button></div><Leaderboard rows={leaderboard} /></section>;
}

function LeaderboardPanel({ leaderboard, loading, error }) {
  return <section className="panel"><div className="panel-head"><div><span className="panel-index">04 / FAN STANDINGS</span><h2>Leaderboard</h2></div></div>{error ? <StateBox title="Leaderboard unavailable" detail={error} /> : loading ? <StateBox title="Loading leaderboard" loading /> : <Leaderboard rows={leaderboard} />}</section>;
}

function Leaderboard({ rows }) {
  return rows.length ? <ol className="leaderboard-list">{rows.map((row) => <li key={`${row.rank}-${row.name}`}><span className={`rank rank-${row.rank}`}>{String(row.rank).padStart(2, '0')}</span><span className="leader-name">{row.name}</span><b>{row.points}<small> PTS</small></b></li>)}</ol> : <StateBox title="No points on the board" detail="Predictions will be ranked here as overs are scored." compact />;
}

function ChatPanel({ user, messages, connection, busy, feedback, text, onText, onSend }) {
  return <section className="panel chat-panel"><div className="panel-head"><div><span className="panel-index">05 / THE STANDS</span><h2>Fan chat</h2></div><span className={`chat-status ${connection === 'connected' ? 'online' : ''}`}><i />{connection === 'connected' ? 'Connected' : connection === 'connecting' ? 'Connecting' : 'Reconnecting'}</span></div>
    <div className="chat-guideline">Keep it cricket. Messages are moderated before they appear.</div><div className="chat-stream" aria-live="polite" aria-relevant="additions">{messages.map((message, index) => <article className="chat-message" key={message._id || `${message.user}-${index}`}><span className="chat-avatar" aria-hidden="true">{message.name?.[0]?.toUpperCase() || 'F'}</span><div><div className="chat-author">{message.name || 'Fan'}<time>{message.createdAt ? new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</time></div><p>{message.text}</p></div></article>)}{!messages.length && <div className="chat-empty"><span aria-hidden="true">◌</span><b>The conversation starts here</b><small>Accepted fan messages appear live.</small></div>}</div>
    {user?.role === 'Fan' ? <form className="chat-compose" onSubmit={onSend}><label className="sr-only" htmlFor="fan-message">Your chat message</label><input id="fan-message" maxLength={300} placeholder="Add your voice to the stands…" value={text} onChange={(event) => onText(event.target.value)} disabled={busy} /><button className="send-button" disabled={busy || !text.trim()} aria-label="Send message">{busy ? '…' : '↑'}</button></form> : <p className="auth-hint">Sign in with a Fan account to join the conversation.</p>}{feedback && <p className={`form-feedback ${feedback.kind || ''}`} role="status">{feedback.text}</p>}</section>;
}

function AskPanel({ question, setQuestion, answer, busy, error, onAsk }) {
  return <section className="panel ask-panel"><div className="panel-head"><div><span className="panel-index">MATCH INTELLIGENCE</span><h2>Ask the Match</h2></div><span className="ask-spark" aria-hidden="true">✳</span></div><p className="ask-description">Ask for a fact from the stored scorecard. Answers stay grounded in recorded match data.</p><form className="ask-form" onSubmit={onAsk}><label className="sr-only" htmlFor="match-question">Question about this match</label><input id="match-question" maxLength={300} placeholder="Who is the top scorer?" value={question} onChange={(event) => setQuestion(event.target.value)} /><button disabled={busy || !question.trim()}>{busy ? 'Checking…' : 'Ask'}<span aria-hidden="true">↗</span></button></form>{error && <p className="form-feedback error" role="status">{error}</p>}{answer && <div className="answer-box" role="status"><span>ANSWER</span><p>{answer}</p></div>}</section>;
}

function AuthDialog({ open, onClose, onAuth, busy, error }) {
  const [mode, setMode] = useState('login'); const [name, setName] = useState(''); const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  useEffect(() => { if (!open) return undefined; const closeOnEscape = (event) => { if (event.key === 'Escape') onClose(); }; window.addEventListener('keydown', closeOnEscape); return () => window.removeEventListener('keydown', closeOnEscape); }, [open, onClose]);
  if (!open) return null;
  return <div className="dialog-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}><section className="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-heading"><button className="dialog-close" onClick={onClose} aria-label="Close sign in dialog">×</button><div className="auth-brand"><img className="brand-logo brand-logo-auth" src="/krikbuzz-logo-full.png" alt="Krikbuzz Live" /></div><span className="panel-index">YOUR PLACE IN THE STANDS</span><h2 id="auth-heading">{mode === 'login' ? 'Welcome back.' : 'Join the match.'}</h2><p className="dialog-lede">Fan predictions and match chat start with your account.</p><div className="auth-switch"><button className={mode === 'login' ? 'selected' : ''} onClick={() => setMode('login')}>Sign in</button><button className={mode === 'signup' ? 'selected' : ''} onClick={() => setMode('signup')}>Create account</button></div><form className="auth-form" onSubmit={(event) => { event.preventDefault(); onAuth({ mode, name, email, password }); }}>
    {mode === 'signup' && <label>Name<input autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={100} /></label>}<label>Email<input autoComplete="email" type="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label><label>Password<input autoComplete={mode === 'login' ? 'current-password' : 'new-password'} type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={8} required /></label><button className="primary-button" disabled={busy}>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in' : 'Create Fan account'}<span aria-hidden="true">↗</span></button>{error && <p className="form-feedback error" role="alert">{error}</p>}</form><small className="role-note">Public registration creates a Fan account. Admin access is assigned by an operator.</small></section></div>;
}

function StateBox({ title, detail, loading = false, compact = false }) { return <div className={`state-box ${compact ? 'compact' : ''}`}>{loading && <div className="loading-brand"><img className="brand-logo brand-logo-loading" src="/krikbuzz-logo-full.png" alt="Krikbuzz Live" /><span className="loader" aria-hidden="true" /></div>}<b>{title}</b>{detail && <p>{detail}</p>}</div>; }

function App() {
  const [matches, setMatches] = useState([]); const [matchId, setMatchId] = useState('demo'); const [match, setMatch] = useState(null);
  const [balls, setBalls] = useState([]); const [leaderboard, setLeaderboard] = useState([]); const [messages, setMessages] = useState([]);
  const [token, setToken] = useState(() => localStorage.getItem('krikbuzz-token'));
  const [user, setUser] = useState(() => { try { return JSON.parse(localStorage.getItem('krikbuzz-user') || 'null'); } catch { return null; } });
  const [view, setView] = useState('commentary'); const [loading, setLoading] = useState(true); const [matchError, setMatchError] = useState(''); const [leaderboardError, setLeaderboardError] = useState('');
  const [liveState, setLiveState] = useState('connecting'); const [authOpen, setAuthOpen] = useState(false); const [authBusy, setAuthBusy] = useState(false); const [authError, setAuthError] = useState('');
  const [simulatorFeedback, setSimulatorFeedback] = useState(''); const [simulatorBusy, setSimulatorBusy] = useState(false); const [simulatorStatus, setSimulatorStatus] = useState('unknown');
  const [prediction, setPrediction] = useState(null); const [predictionBusy, setPredictionBusy] = useState(false); const [predictionFeedback, setPredictionFeedback] = useState('');
  const [chatText, setChatText] = useState(''); const [chatBusy, setChatBusy] = useState(false); const [chatFeedback, setChatFeedback] = useState(null);
  const [question, setQuestion] = useState(''); const [answer, setAnswer] = useState(''); const [askError, setAskError] = useState(''); const [askBusy, setAskBusy] = useState(false);
  const lastSeq = useRef(0); const liveStateRef = useRef('connecting');

  const setConnection = useCallback((value) => { liveStateRef.current = value; setLiveState(value); }, []);
  const loadMatch = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const result = await api(`/matches/${encodeURIComponent(matchId)}/balls?since=0`);
      setBalls(result.balls); lastSeq.current = result.balls.at(-1)?.seq || 0; setMatchError('');
    } catch (error) { setMatchError(error.message); }
    try {
      const result = await api('/matches'); setMatches(result.matches);
      setMatch(result.matches.find((item) => item._id === matchId) || null);
      if (!result.matches.some((item) => item._id === matchId)) setMatchError(result.matches.length ? 'This match is not available.' : 'No matches are available yet. The demo match must be seeded in MongoDB.');
    } catch (error) { setMatchError(error.message); setMatch(null); }
    try { const result = await api(`/matches/${encodeURIComponent(matchId)}/leaderboard`); setLeaderboard(result.leaderboard); setLeaderboardError(''); }
    catch (error) { setLeaderboardError(error.message); }
    setLoading(false);
  }, [matchId]);
  useEffect(() => { loadMatch(); const timer = setInterval(() => loadMatch(true), 15000); return () => clearInterval(timer); }, [loadMatch]);
  useEffect(() => { setMessages([]); setPrediction(null); setPredictionFeedback(''); }, [matchId]);

  useEffect(() => {
    let disposed = false; let socket; let retryTimer; let retryDelay = 1000;
    const connect = () => {
      if (disposed) return;
      setConnection(retryDelay === 1000 ? 'connecting' : 'reconnecting');
      let url;
      try { url = new URL(websocketBase); url.searchParams.set('matchId', matchId); url.searchParams.set('since', String(lastSeq.current)); }
      catch { setConnection('disconnected'); return; }
      socket = new WebSocket(url);
      socket.onopen = () => { retryDelay = 1000; setConnection('connected'); };
      socket.onmessage = (event) => {
        let item; try { item = JSON.parse(event.data); } catch { return; }
        if (item.type === 'ball') {
          lastSeq.current = Math.max(lastSeq.current, Number(item.seq) || 0);
          setBalls((old) => old.some((ball) => ball.seq === item.seq) ? old : [...old, item].sort((a, b) => a.seq - b.seq));
          setMatch((old) => old ? { ...old, score: (old.score || 0) + ballTotal(item), wickets: (old.wickets || 0) + Number(Boolean(item.wicket)), legalBalls: (old.legalBalls || 0) + Number(Boolean(item.legal)), runRate: (old.legalBalls + Number(Boolean(item.legal))) ? Number((((old.score || 0) + ballTotal(item)) / ((old.legalBalls + Number(Boolean(item.legal))) / 6)).toFixed(2)) : 0, status: 'live' } : old);
        } else if (item.type === 'commentary') setBalls((old) => old.map((ball) => ball.seq === item.seq ? { ...ball, commentary: item.commentary } : ball));
        else if (item.type === 'chat' && item.message) setMessages((old) => old.some((message) => message._id === item.message._id) ? old : [...old, item.message].slice(-80));
      };
      socket.onerror = () => socket.close();
      socket.onclose = () => { if (!disposed) { setConnection('reconnecting'); retryTimer = setTimeout(connect, retryDelay); retryDelay = Math.min(retryDelay * 1.8, 12000); } };
    };
    connect(); return () => { disposed = true; clearTimeout(retryTimer); socket?.close(); };
  }, [matchId, setConnection]);

  const currentBalls = useMemo(() => balls.filter((ball) => !match?.currentInnings || ball.innings === match.currentInnings), [balls, match?.currentInnings]);
  const currentOver = Math.floor((match?.legalBalls || 0) / 6);
  const latestOverBalls = currentBalls.filter((ball) => ball.over === Math.max(0, currentOver - Number(match?.legalBalls % 6 === 0 && match?.legalBalls > 0))).slice(-8);

  const handleAuth = async ({ mode, name, email, password }) => {
    setAuthBusy(true); setAuthError('');
    try {
      const result = await api(`/auth/${mode === 'signup' ? 'signup' : 'login'}`, { method: 'POST', body: JSON.stringify({ ...(mode === 'signup' ? { name } : {}), email, password }) });
      localStorage.setItem('krikbuzz-token', result.token); localStorage.setItem('krikbuzz-user', JSON.stringify(result.user)); setToken(result.token); setUser(result.user); setAuthOpen(false);
    } catch (error) { setAuthError(error.message); } finally { setAuthBusy(false); }
  };
  const signOut = () => { localStorage.removeItem('krikbuzz-token'); localStorage.removeItem('krikbuzz-user'); setToken(null); setUser(null); setPrediction(null); };
  const submitPrediction = async (payload) => {
    setPredictionBusy(true); setPredictionFeedback('');
    try { await api(`/matches/${encodeURIComponent(matchId)}/predictions`, { method: 'POST', body: JSON.stringify(payload) }); setPrediction({ ...payload, scored: false }); setPredictionFeedback('Prediction locked in. It will be scored when the over is complete.'); await loadMatch(true); }
    catch (error) { setPredictionFeedback(error.status === 409 ? 'This over is locked or you already submitted a prediction for it.' : error.message); }
    finally { setPredictionBusy(false); }
  };
  const submitChat = async (event) => {
    event.preventDefault(); if (!chatText.trim()) return; setChatBusy(true); setChatFeedback(null);
    try {
      const result = await api(`/matches/${encodeURIComponent(matchId)}/chat`, { method: 'POST', body: JSON.stringify({ text: chatText.trim() }) });
      setMessages((old) => old.some((message) => message._id === result.message._id) ? old : [...old, result.message].slice(-80)); setChatText(''); setChatFeedback({ kind: 'success', text: 'Message sent.' });
    } catch (error) { setChatFeedback({ kind: error.status === 422 ? 'blocked' : error.status === 429 ? 'rate' : 'error', text: error.status === 422 ? 'That message was blocked by moderation. Edit it and try again.' : error.status === 429 ? 'You’ve reached the chat limit. Wait a few seconds before sending again.' : error.status === 503 ? 'Moderation is temporarily unavailable. Your message was not sent.' : error.message }); }
    finally { setChatBusy(false); }
  };
  const submitQuestion = async (event) => {
    event.preventDefault(); if (!question.trim()) return; setAskBusy(true); setAskError(''); setAnswer('');
    try { setAnswer((await api(`/matches/${encodeURIComponent(matchId)}/ask`, { method: 'POST', body: JSON.stringify({ question: question.trim() }) })).answer); }
    catch (error) { setAskError(error.message); }
    finally { setAskBusy(false); }
  };
  const controlSimulator = async (action) => {
    setSimulatorBusy(true); setSimulatorFeedback('');
    try { const result = await api(`/matches/demo/simulate${action === 'stop' ? '/stop' : ''}`, { method: 'POST' }); setSimulatorStatus(result.status); setSimulatorFeedback(action === 'stop' ? 'Simulator stopped.' : 'Simulator running. Deliveries are saved and broadcast as they are processed.'); await loadMatch(true); }
    catch (error) { setSimulatorFeedback(error.message); }
    finally { setSimulatorBusy(false); }
  };

  const chooseMatch = (id) => { setMatchId(id); setView('commentary'); };
  const renderPanel = () => {
    if (view === 'commentary') return <CommentaryPanel balls={currentBalls} loading={loading && !currentBalls.length} error={matchError} />;
    if (view === 'scorecard') return <ScorecardPanel balls={balls} match={match || {}} />;
    if (view === 'predictions') return <PredictionsPanel match={match || {}} balls={balls} user={user} leaderboard={leaderboard} prediction={prediction} onSubmit={submitPrediction} busy={predictionBusy} feedback={predictionFeedback} onLeaderboard={() => loadMatch(true)} />;
    if (view === 'leaderboard') return <LeaderboardPanel leaderboard={leaderboard} loading={loading} error={leaderboardError} />;
    return <ChatPanel user={user} messages={messages} connection={liveState} busy={chatBusy} feedback={chatFeedback} text={chatText} onText={setChatText} onSend={submitChat} />;
  };

  return <div className="app-shell" id="top"><Header user={user} onAccount={() => user ? signOut() : setAuthOpen(true)} /><main className="page-shell">
    <div className="masthead"><div><div className="masthead-eyebrow"><span /> REAL-TIME CRICKET, IN FULL</div><h1>Midnight <em>Arena</em></h1><p>Every delivery has a story. Stay for all of it.</p></div><MatchPicker matches={matches} value={matchId} onChange={chooseMatch} /></div>
    {loading ? <LoadingStage label="Connecting to match data" /> : match ? <ScoreHero match={match} liveState={liveState} balls={latestOverBalls} isDemo={matchId === 'demo'} /> : <section className="match-unavailable"><span className="unavailable-icon">!</span><div><b>Match data unavailable</b><p>{matchError || 'No match data is available. Check the service connection or seed the demo match.'}</p></div><button onClick={() => loadMatch()}>Retry</button></section>}
    {user?.role === 'Admin' && matchId === 'demo' && <section className="admin-simulator" aria-label="Admin simulator controls"><div><b>DEMO SIMULATOR</b><span>Status: {simulatorStatus}</span></div><button disabled={simulatorBusy} onClick={() => controlSimulator('start')}>{simulatorBusy ? 'Working…' : 'Start simulator'}</button><button disabled={simulatorBusy} onClick={() => controlSimulator('stop')}>Stop simulator</button>{simulatorFeedback && <p role="status">{simulatorFeedback}</p>}</section>}
    <SectionNav active={view} onChange={setView} />
    <div className="content-grid"><div className="main-column">{renderPanel()}</div><aside className="right-rail"><AskPanel question={question} setQuestion={setQuestion} answer={answer} busy={askBusy} error={askError} onAsk={submitQuestion} />
      <section className="rail-card account-card"><span className="panel-index">YOUR MATCH ACCESS</span>{user ? <><h3>In the stands.</h3><p>Signed in as <b>{user.name}</b>. Your account role is <b>{user.role}</b>.</p><button className="rail-link" onClick={signOut}>Sign out <span>↗</span></button></> : <><h3>Bring your voice.</h3><p>Join the live chat and put your cricket instincts on the leaderboard.</p><button className="rail-link" onClick={() => setAuthOpen(true)}>Fan sign in <span>↗</span></button></>}</section>
      <section className="rail-card legend-card"><span className="panel-index">THE BALL MARKERS</span><div><i className="legend-dot boundary" /> Boundary</div><div><i className="legend-dot wicket" /> Wicket</div><div><i className="legend-dot extra" /> Extra</div></section>
    </aside></div><footer className="site-footer"><Brand variant="footer" /><p>Built around the moments between the numbers.</p><span>LIVE MATCH CENTRE <i /></span></footer>
  </main><AuthDialog open={authOpen} onClose={() => { setAuthOpen(false); setAuthError(''); }} onAuth={handleAuth} busy={authBusy} error={authError} /></div>;
}

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);
