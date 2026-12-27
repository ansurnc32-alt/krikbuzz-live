import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import './arena.css';
import './hero-layout.css';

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
  ['commentary', 'Commentary'], ['scorecard', 'Scorecard'], ['playing-xi', 'Playing XI'], ['predictions', 'Predictions'], ['leaderboard', 'Leaderboard'], ['chat', 'Fan chat'],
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

function SpotlightPortrait({ name, roleLabel, teamShort, imageUrl, accent }) {
  if (imageUrl) return <img className="hero-spotlight-img" src={imageUrl} alt={`${name} (${roleLabel})`} />;
  if (name && name !== 'Player not announced') {
    const theme = { shortName: teamShort || 'XI', accent, jersey: '#162b42', trim: accent };
    return <div className="hero-spotlight-avatar"><PlayerAvatar name={name} role={roleLabel} theme={theme} index={roleLabel === 'BOWLER' ? 7 : 1} /></div>;
  }
  return <svg className="hero-spotlight-placeholder" viewBox="0 0 160 152" aria-hidden="true">
    <defs>
      <radialGradient id={`sp-${roleLabel}`} cx="50%" cy="35%" r="65%">
        <stop offset="0%" stopColor={accent} stopOpacity="0.22" />
        <stop offset="100%" stopColor="#0d1829" stopOpacity="0.95" />
      </radialGradient>
    </defs>
    <rect width="160" height="152" fill={`url(#sp-${roleLabel})`} />
    <path d="M36 152C40 116 56 102 80 102C104 102 120 116 124 152Z" fill="#172940" stroke={accent} strokeOpacity="0.45" strokeWidth="1.5" />
    <circle cx="80" cy="64" r="24" fill="#1d324d" stroke={accent} strokeOpacity="0.45" strokeWidth="1.5" />
    <text x="80" y="138" textAnchor="middle" fill={accent} fontSize="10" fontWeight="800" fontFamily="sans-serif" opacity="0.75">{teamShort || 'XI'}</text>
  </svg>;
}

function findPlayerMeta(teams, playerName) {
  if (!playerName) return null;
  const target = playerName.trim().toLowerCase();
  for (const team of teams) {
    const list = team?.playingXI || team?.players || [];
    const found = list.find((p) => (typeof p === 'string' ? p : p?.name)?.trim().toLowerCase() === target);
    if (found) return typeof found === 'string' ? { name: found, team: team.name, imageUrl: '' } : { ...found, team: found.team || team.name };
  }
  return null;
}

function ScoreHero({ match, liveState, balls }) {
  const teams = match.teams || [];
  const positions = Array.from({ length: 6 }, (_, index) => balls.filter((ball) => ball.ball === index + 1).at(-1));
  const latest = balls.at(-1);
  const homeLogo = teams[0]?.logoUrl || teams[0]?.logo || '';
  const awayLogo = teams[1]?.logoUrl || teams[1]?.logo || '';
  const battingInnings = match.innings?.find((inn) => inn.number === (match.currentInnings || 1));
  const battingTeam = teams.find((t) => t.name === battingInnings?.battingTeam) || teams[0];
  const bowlingTeam = teams.find((t) => t.name !== battingTeam?.name) || teams[1];
  const strikerName = latest?.batter || match.currentBatter || '';
  const bowlerName = latest?.bowler || match.currentBowler || '';
  const strikerMeta = findPlayerMeta(teams, strikerName);
  const bowlerMeta = findPlayerMeta(teams, bowlerName);

  return <section className="match-hero" aria-label="Current match score">
    <div className="hero-topline"><div className="live-flag"><i />{match.status === 'live' ? 'LIVE MATCH' : String(match.status || 'MATCH').toUpperCase()}</div><div className="hero-top-right"><span className="series-label">KRICKBUZZ MATCH CENTRE</span><ConnectionBadge state={liveState} /></div></div>
    <header className="hero-top-zone"><div><p className="eyebrow light">{match.status === 'live' ? 'LIVE CRICKET' : 'MATCH CENTRE'}</p><h1>{teams.length ? <>{teams[0].name} <span>vs</span> {teams[1].name}</> : 'Match centre'}</h1><p className="match-subtitle">{match.currentInnings ? `Innings ${match.currentInnings}` : 'Match information'}<i>·</i>{latest ? `Latest delivery ${latest.over}.${latest.ball}` : 'Waiting for play to begin'}</p></div><div className="innings-chip">INNINGS <b>{match.currentInnings || 1}</b></div></header>
    <div className="hero-middle-zone">
      <div className="hero-team hero-team-home">
        <div className="hero-team-visual">
          {homeLogo && <img className="hero-team-logo" src={homeLogo} alt={`${teams[0]?.name || 'Home'} crest`} />}
          <span className="hero-team-code">{teams[0]?.shortName || '—'}</span>
        </div>
        <b>{teams[0]?.name || 'Team one'}</b>
      </div>
      <div className="hero-score-center">
        <div className="score-number">{match.score ?? 0}<span>/</span>{match.wickets ?? 0}</div>
        <div className="score-caption">RUNS / WICKETS</div>
      </div>
      <div className="hero-team hero-team-away">
        <div className="hero-team-visual">
          <span className="hero-team-code">{teams[1]?.shortName || '—'}</span>
          {awayLogo && <img className="hero-team-logo" src={awayLogo} alt={`${teams[1]?.name || 'Away'} crest`} />}
        </div>
        <b>{teams[1]?.name || 'Team two'}</b>
      </div>
    </div>
    <div className="hero-bottom-zone">
      <div className="hero-stats-grid">
        <div className="hero-stat"><span>OVERS</span><b>{displayOvers(match.legalBalls || 0)}</b><small>(legal deliveries)</small></div>
        <div className="hero-stat"><span>RUN RATE</span><b>{Number(match.runRate || 0).toFixed(2)}</b><small>runs per over</small></div>
        <div className="hero-stat"><span>PARTNERSHIP</span><b>—</b><small>not provided by match data</small></div>
        <div className="hero-progress">
          <div className="hero-progress-head"><span>OVER PROGRESSION</span><span className="hero-current-over">CURRENT OVER <b>{latest ? latest.over + 1 : Math.floor((match.legalBalls || 0) / 6) + 1}</b></span></div>
          <div className="hero-over-balls">{positions.map((ball, index) => <span key={index} className={`ball-chip ${ball ? ballTone(ball) : 'unbowled'}`} title={ball ? `Over ${ball.over + 1}, delivery ${index + 1}` : `Delivery ${index + 1} not bowled`}>{ball ? ball.wicket ? 'W' : ball.extraType ? (ball.extraType === 'wide' ? 'Wd' : ball.extraType === 'no-ball' ? 'Nb' : ballTotal(ball)) : ballTotal(ball) : index + 1}</span>)}</div>
        </div>
      </div>
    </div>
    <article className="hero-player-card hero-player-card-left" aria-label="Current striker">
      <div className="hero-player-art"><SpotlightPortrait name={strikerName || 'Player not announced'} roleLabel="STRIKER" teamShort={battingTeam?.shortName} imageUrl={strikerMeta?.imageUrl} accent="#c6f36b" /></div>
      <div className="hero-player-info"><b>{strikerName || 'Player not announced'}</b><span className="hero-role">STRIKER</span><small>{strikerMeta?.team || battingTeam?.name || 'Awaiting team sheet'}</small></div>
    </article>
    <article className="hero-player-card hero-player-card-right" aria-label="Current bowler">
      <div className="hero-player-art"><SpotlightPortrait name={bowlerName || 'Player not announced'} roleLabel="BOWLER" teamShort={bowlingTeam?.shortName} imageUrl={bowlerMeta?.imageUrl} accent="#36b8f4" /></div>
      <div className="hero-player-info"><b>{bowlerName || 'Player not announced'}</b><span className="hero-role bowler-role">BOWLER</span><small>{bowlerMeta?.team || bowlingTeam?.name || 'Awaiting team sheet'}</small></div>
    </article>
  </section>;
}
function LoadingStage({ label = 'Preparing your match...' }) {
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches || false);
  const [videoFailed, setVideoFailed] = useState(false);
  useEffect(() => { const query = window.matchMedia?.('(prefers-reduced-motion: reduce)'); if (!query) return undefined; const update = () => setReducedMotion(query.matches); query.addEventListener?.('change', update); return () => query.removeEventListener?.('change', update); }, []);
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prevOverflow; };
  }, []);
  return <section className="arena-loader" role="status" aria-live="polite" aria-label={label}>
    <div className="loader-video-wrap">
      {!videoFailed ? <video className="loader-video" src="/arena/krikbuzz-loader.mp4" muted playsInline loop autoPlay={!reducedMotion} preload="auto" aria-hidden="true" onLoadedData={(event) => { if (reducedMotion) event.currentTarget.pause(); }} onError={() => setVideoFailed(true)} /> : <img className="brand-logo loader-fallback-logo" src="/krikbuzz-logo-full.png" alt="Krikbuzz Live" />}
    </div>
    <div className="loader-meta">
      <img className="brand-logo loader-brand-logo" src="/krikbuzz-logo-full.png" alt="Krikbuzz Live" />
      <div className="loader-status-row"><span className="loader" aria-hidden="true" /><span className="loader-status">{label}</span></div>
    </div>
  </section>;
}

function MatchPicker({ matches, value, onChange }) {
  return <label className="match-picker"><span>FOLLOWING</span><select value={value} onChange={(event) => onChange(event.target.value)} aria-label="Choose match">{matches.map((item) => <option key={item._id} value={item._id}>{item.teams?.map((team) => team.shortName).join(' · ') || item._id}</option>)}</select></label>;
}

function SectionNav({ active, onChange }) {
  return <nav className="section-nav" aria-label="Match sections">{NAV.map(([key, label]) => <button key={key} className={active === key ? 'active' : ''} aria-current={active === key ? 'page' : undefined} onClick={() => onChange(key)}>{label}{key === 'chat' && <span className="nav-live-dot" />}</button>)}</nav>;
}

function computeMomentum(balls) {
  const byOver = new Map();
  for (const ball of balls) {
    const overNum = (Number(ball.over) || 0) + 1;
    const entry = byOver.get(overNum) || { over: overNum, runs: 0, wickets: 0 };
    entry.runs += ballTotal(ball);
    if (ball.wicket) entry.wickets += 1;
    byOver.set(overNum, entry);
  }
  return [...byOver.values()].sort((a, b) => a.over - b.over);
}

function MatchMomentum({ balls }) {
  const overs = useMemo(() => computeMomentum(balls), [balls]);
  const maxRuns = Math.max(6, ...overs.map((item) => item.runs));
  return <div className="momentum-card" aria-label="Innings momentum">
    <div className="momentum-head"><span className="panel-index">INNINGS MOMENTUM</span><small>{overs.length ? `${overs.length} over${overs.length === 1 ? '' : 's'} bowled` : 'Runs per over & wickets'}</small></div>
    {overs.length ? <div className="momentum-bars" role="img" aria-label="Runs and wickets per over">{overs.slice(-12).map((item) => {
      const heightPct = Math.max(12, Math.round((item.runs / maxRuns) * 100));
      return <div key={item.over} className="momentum-col" title={`Over ${item.over}: ${item.runs} runs${item.wickets ? `, ${item.wickets} wicket${item.wickets === 1 ? '' : 's'}` : ''}`}>
        <span className="momentum-runs">{item.runs}</span>
        <div className="momentum-bar-track"><div className={`momentum-bar ${item.runs >= 10 ? 'hot' : ''}`} style={{ height: `${heightPct}%` }}>{item.wickets > 0 && <span className="momentum-wicket" aria-label={`${item.wickets} wicket`} />}</div></div>
        <span className="momentum-over">Ov {item.over}</span>
      </div>;
    })}</div> : <p className="momentum-empty">No deliveries yet — over-by-over runs and wickets will plot here automatically.</p>}
  </div>;
}

function CommentaryPanel({ balls, loading, error, liveState }) {
  const recent = [...balls].reverse();
  const timelineRef = useRef(null);
  useEffect(() => {
    if (timelineRef.current) timelineRef.current.scrollTop = 0;
  }, [recent.length]);
  return <section className="panel" aria-labelledby="commentary-heading"><div className="panel-head"><div><span className="panel-index">01 / LIVE FEED</span><h2 id="commentary-heading">Ball by ball</h2></div><span className="panel-note">Newest first</span></div>
    {!error && <MatchMomentum balls={balls} />}
    {error ? <StateBox title="Commentary unavailable" detail={error} /> : loading ? <StateBox title="Loading the feed" detail="Fetching saved deliveries from the match." loading /> : recent.length ? <div ref={timelineRef} className="delivery-timeline">{recent.map((ball, index) => {
      const tone = ballTone(ball);
      const total = ballTotal(ball);
      const tag = ball.extraType ? `${ball.extraType}${ball.extras ? ` · +${ball.extras} extra${ball.extras === 1 ? '' : 's'}` : ''}` : ball.wicket ? (ball.wicketType || 'Wicket') : total >= 4 ? (total === 6 ? 'Maximum' : 'Boundary') : 'Delivery';
      return <article key={ball._id || ball.seq} className={`delivery-row ${tone} ${index === 0 ? 'is-latest' : ''}`}>
        <div className="delivery-over"><span>{ball.over}.{ball.ball}</span><small>#{ball.seq}</small></div>
        <div className="delivery-copy">
          <div className="delivery-matchup"><b>{ball.bowler}</b> <span>to</span> <b>{ball.batter}</b>{index === 0 && <em className="latest-badge">LATEST</em>}</div>
          {ball.commentary && <p>{ball.commentary}</p>}
          <div className="delivery-meta"><span className={`delivery-tag ${tone}`}>{tag}</span><small>{total} run{total === 1 ? '' : 's'}{ball.extras ? ` (${ball.extras} extra${ball.extras === 1 ? '' : 's'})` : ''}</small></div>
        </div>
        <div className="delivery-result">{ball.wicket ? <span className="result-pill wicket">W</span> : <span className={`result-pill ${tone}`}>{total}{ball.extraType ? 'E' : ''}</span>}</div>
      </article>;
    })}</div> : <div className="commentary-empty-stadium">
      <div className="empty-pitch-graphic" aria-hidden="true">
        <svg viewBox="0 0 120 72" width="120" height="72" fill="none" xmlns="http://www.w3.org/2000/svg">
          <rect x="6" y="10" width="108" height="52" rx="12" fill="#122236" stroke="#314761" />
          <path d="M22 36H98" stroke="#2d4862" strokeWidth="1.5" strokeDasharray="4 4" />
          <rect x="34" y="25" width="52" height="22" rx="4" fill="#1b3544" stroke="#c6f36b" strokeOpacity="0.45" />
          <line x1="42" y1="26" x2="42" y2="46" stroke="#dbe7f3" strokeOpacity="0.45" strokeWidth="1.5" />
          <line x1="78" y1="26" x2="78" y2="46" stroke="#dbe7f3" strokeOpacity="0.45" strokeWidth="1.5" />
          <circle cx="60" cy="36" r="7.5" fill="#ff647c" />
          <path d="M55 31.5C58 34.5 58 37.5 55 40.5M65 31.5C62 34.5 62 37.5 65 40.5" stroke="#fff" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      </div>
      <h3>Waiting for the first delivery</h3>
      <p>The action will appear here as the match unfolds.</p>
      <div className="empty-live-pill"><ConnectionBadge state={liveState} /></div>
    </div>}
  </section>;
}

function InningsSummaryCard({ matchId, innings, ballCount, user }) {
  const [summary, setSummary] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const fetchSummary = useCallback(async () => {
    if (!user || !matchId) return;
    setBusy(true); setError('');
    try {
      const data = await api(`/matches/${encodeURIComponent(matchId)}/summary?innings=${innings}`);
      setSummary(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }, [matchId, innings, user]);

  useEffect(() => {
    if (user) void fetchSummary();
    else { setSummary(null); setError(''); }
  }, [user, ballCount, fetchSummary]);

  return <div className="summary-card" aria-label="AI Innings Summary">
    <div className="summary-head">
      <div><span className="panel-index">AI INNINGS SUMMARY</span><h3>Three key highlights</h3></div>
      {user && <button type="button" className="text-button" disabled={busy} onClick={fetchSummary}>{busy ? 'Updating…' : 'Refresh ↻'}</button>}
    </div>
    {!user ? <p className="summary-muted">Sign in to view the AI innings summary.</p>
      : busy && !summary ? <div className="summary-loading" role="status"><span className="loader" aria-hidden="true" /><span>Generating innings highlights…</span></div>
      : error ? <p className="form-feedback error" role="status">{error}</p>
      : summary?.status === 'insufficient_data' ? <p className="summary-muted">{summary.message}</p>
      : summary?.highlights?.length ? <ol className="summary-list">{summary.highlights.map((item, idx) => <li key={idx}><span>{String(idx + 1).padStart(2, '0')}</span><p>{item}</p></li>)}</ol>
      : <p className="summary-muted">Innings summary will appear once deliveries are recorded.</p>}
  </div>;
}

function ScorecardPanel({ balls, match, user, matchId }) {
  const innings = balls.filter((ball) => !match.currentInnings || ball.innings === match.currentInnings);
  const batters = scoreBatters(innings); const bowlers = scoreBowlers(innings);
  return <section className="panel"><div className="panel-head"><div><span className="panel-index">02 / INNINGS DATA</span><h2>Scorecard</h2></div><span className="panel-note">Innings {match.currentInnings || 1}</span></div>
    <InningsSummaryCard matchId={matchId} innings={match.currentInnings || 1} ballCount={innings.length} user={user} />
    <ScoreTable title="Batting" headers={['Batter', 'R', '4s', '6s']} rows={batters.map((row) => [row.name, row.runs, row.fours, row.sixes])} empty="Batter figures appear after deliveries are recorded." />
    <ScoreTable title="Bowling" headers={['Bowler', 'Overs', 'Runs', 'W']} rows={bowlers.map((row) => [row.name, displayOvers(row.legal), row.conceded, row.wickets])} empty="Bowler figures appear after deliveries are recorded." />
    <p className="data-caveat">Figures are calculated from stored deliveries. Batter balls faced and extras breakdown are not currently exposed by the API.</p>
  </section>;
}

function ScoreTable({ title, headers, rows, empty }) {
  return <div className="score-table-wrap"><h3>{title}</h3><table className="score-table"><thead><tr>{headers.map((header) => <th key={header}>{header}</th>)}</tr></thead><tbody>{rows.length ? rows.map((row, i) => <tr key={`${row[0]}-${i}`}>{row.map((cell, j) => j === 0 ? <th scope="row" key={j}>{cell}</th> : <td key={j}>{cell}</td>)}</tr>) : <tr><td colSpan={headers.length} className="table-empty">{empty}</td></tr>}</tbody></table></div>;
}

function hashSeed(input) {
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function teamTheme(team, index) {
  const short = String(team?.shortName || team?.name?.slice(0, 2) || `T${index + 1}`).toUpperCase();
  const presets = [
    { accent: '#c6f36b', jersey: '#1b3536', trim: '#c6f36b' },
    { accent: '#36b8f4', jersey: '#152e4f', trim: '#36b8f4' },
  ];
  const palette = team?.kitColor
    ? { accent: team.kitColor, jersey: team.jerseyColor || '#1a2e47', trim: team.kitColor }
    : presets[index % presets.length];
  return {
    name: team?.name || `Team ${index + 1}`,
    shortName: short,
    logo: team?.logoUrl || team?.logo || '',
    ...palette,
  };
}

function resolvePlayingXI(match, team, index) {
  const rawList = team?.playingXI || team?.players || team?.squad || match?.playingXI?.[index] || match?.playingXI?.[team?.shortName] || match?.players?.[index];
  if (!Array.isArray(rawList)) return [];
  return rawList.slice(0, 11).filter((player) => typeof player === 'string' ? player.trim() : Boolean(player?.name)).map((player, idx) => {
    if (typeof player === 'string') return { name: player, role: 'Player', isCaptain: false, isKeeper: false };
    const role = player.role || 'Player';
    return {
      name: player.name,
      role,
      imageUrl: player.imageUrl || '',
      team: player.team || team?.name || '',
      isCaptain: Boolean(player.isCaptain || player.captain),
      isKeeper: Boolean(player.isKeeper || player.wicketkeeper || /keeper|wk/i.test(role)),
    };
  });
}

function PlayerAvatar({ name, role, theme, index }) {
  const seed = hashSeed(`${theme.shortName}:${index}:${name}`);
  const skins = ['#f3c6a5', '#d99b72', '#b97750', '#8b5438', '#ecc19c', '#c88761'];
  const hairs = ['#181c24', '#2c221e', '#463226', '#10151d', '#5c3c28', '#222834'];
  const skin = skins[seed % skins.length];
  const hair = hairs[(seed >> 3) % hairs.length];
  const hairStyle = (seed >> 6) % 4;
  const isBowler = /bowler/i.test(role);
  const isKeeper = /keeper|wk/i.test(role);
  return <svg className="xi-avatar" viewBox="0 0 72 72" width="56" height="56" aria-hidden="true">
    <defs>
      <linearGradient id={`bg-${theme.shortName}-${index}`} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stopColor={theme.jersey} />
        <stop offset="100%" stopColor="#0f1b2c" />
      </linearGradient>
    </defs>
    <rect width="72" height="72" rx="14" fill={`url(#bg-${theme.shortName}-${index})`} stroke={theme.accent} strokeOpacity="0.35" />
    <path d="M12 72C14 55 23 48 36 48C49 48 58 55 60 72Z" fill={theme.jersey} stroke={theme.trim} strokeWidth="1.6" />
    <path d="M29 48L36 55L43 48" fill="none" stroke={theme.trim} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="31" y="40" width="10" height="10" rx="4" fill={skin} />
    <circle cx="36" cy="30" r="12.5" fill={skin} />
    {hairStyle === 0 && <path d="M23.5 29C23.5 19 29 15 36 15C43 15 48.5 19 48.5 29C46 24 41 22 36 22C31 22 26 24 23.5 29Z" fill={hair} />}
    {hairStyle === 1 && <path d="M23 30C22 18 29 13 38 14C46 15 49 21 48 30C45 23 39 20 33 21C28 22 25 25 23 30Z" fill={hair} />}
    {hairStyle === 2 && <path d="M23 31C23 20 28 15 36 15C44 15 49 20 49 31L46 24C42 21 30 21 26 24Z" fill={hair} />}
    {hairStyle === 3 && <path d="M23.5 28C24 19 29 16 36 16C43 16 48 19 48.5 28C46 23 42 21 36 21C30 21 26 23 23.5 28ZM26 39C29 42 43 42 46 39" fill={hair} stroke={hair} strokeWidth="1.2" strokeLinecap="round" />}
    <circle cx="31.5" cy="30.5" r="1.4" fill="#182230" />
    <circle cx="40.5" cy="30.5" r="1.4" fill="#182230" />
    <path d="M33 35.5C35 37 37 37 39 35.5" stroke="#5a3428" strokeWidth="1.3" strokeLinecap="round" fill="none" />
    {isBowler ? <circle cx="57" cy="54" r="5.5" fill="#ff647c" stroke="#fff" strokeWidth="0.9" /> : isKeeper ? <rect x="51" y="48" width="11" height="12" rx="4" fill={theme.accent} stroke="#101b2d" strokeWidth="1.2" /> : <path d="M55 43L61 45L58 63L52 61Z" fill="#e5c391" stroke="#6c4d2d" strokeWidth="1" />}
    <text x="20" y="65" fill={theme.accent} fontSize="7" fontWeight="800" fontFamily="sans-serif">{theme.shortName}</text>
  </svg>;
}

function PlayingXIPanel({ match }) {
  const teams = match?.teams?.slice(0, 2) || [];
  const [teamIndex, setTeamIndex] = useState(0);
  useEffect(() => { setTeamIndex(0); }, [match?._id]);
  const activeTeam = teams[teamIndex] || teams[0] || {};
  const theme = teamTheme(activeTeam, teamIndex);
  const players = resolvePlayingXI(match, activeTeam, teamIndex);

  return <section className="panel xi-panel" aria-labelledby="xi-heading">
    <div className="panel-head">
      <div><span className="panel-index">03 / MATCH SQUADS</span><h2 id="xi-heading">Playing XI</h2></div>
      <span className="panel-note">{players.length ? 'Official XI' : 'Roster unavailable'}</span>
    </div>
    <div className="xi-team-tabs" role="tablist" aria-label="Select team Playing XI">
      {teams.slice(0, 2).map((team, idx) => {
        const t = teamTheme(team, idx);
        const active = teamIndex === idx;
        return <button key={`${t.shortName}-${idx}`} type="button" role="tab" aria-selected={active} className={`xi-team-tab ${active ? 'active' : ''}`} style={{ '--xi-accent': t.accent }} onClick={() => setTeamIndex(idx)}>
          {t.logo ? <img className="xi-tab-logo" src={t.logo} alt="" /> : <span className="xi-tab-mono">{t.shortName}</span>}
          <span><b>{t.name}</b><small>{t.shortName} · {resolvePlayingXI(match, team, idx).length || 'Roster unavailable'}</small></span>
        </button>;
      })}
    </div>
    <div className="xi-grid" role="tabpanel" aria-label={`${theme.name} Playing XI`}>
      {players.length ? players.map((player, idx) => <article key={`${theme.shortName}-${idx}-${player.name}`} className="xi-card" style={{ '--xi-accent': theme.accent }}>
        <span className="xi-num">{String(idx + 1).padStart(2, '0')}</span>
        {player.imageUrl ? <img className="xi-avatar" src={player.imageUrl} alt={player.name} width="56" height="56" /> : <PlayerAvatar name={player.name} role={player.role} theme={theme} index={idx} />}
        <div className="xi-info">
          <div className="xi-name-row"><b>{player.name}</b>{player.isCaptain && <span className="xi-badge xi-badge-c" title="Captain">C</span>}{player.isKeeper && <span className="xi-badge xi-badge-wk" title="Wicketkeeper">WK</span>}</div>
          <span className="xi-role">{player.role}{player.team ? ` · ${player.team}` : ''}</span>
        </div>
      </article>) : <StateBox title="Playing XI unavailable" detail={`No player roster is stored for ${theme.name}.`} />}
    </div>
  </section>;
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
    <div className="chat-guideline">Keep it cricket. Messages are moderated before they appear.</div>
    <div className="chat-stream" aria-live="polite" aria-relevant="additions">
      {messages.map((message, index) => {
        const isSelf = Boolean(user && ((message.user && (message.user === user._id || message.user === user.id)) || (message.name && user.name && message.name === user.name)));
        return <article className={`chat-message ${isSelf ? 'is-self' : ''}`} key={message._id || `${message.user}-${index}`}>
          <span className="chat-avatar" aria-hidden="true">{message.name?.[0]?.toUpperCase() || 'F'}</span>
          <div className="chat-bubble">
            <div className="chat-author"><span>{message.name || 'Fan'}{isSelf && <em className="chat-self-tag">YOU</em>}</span><time>{message.createdAt ? new Date(message.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : ''}</time></div>
            <p>{message.text}</p>
          </div>
        </article>;
      })}
      {!messages.length && <div className="chat-empty">
        <div className="chat-empty-icon" aria-hidden="true">
          <svg viewBox="0 0 64 48" width="64" height="48" fill="none" xmlns="http://www.w3.org/2000/svg">
            <rect x="6" y="6" width="40" height="26" rx="8" fill="#172b42" stroke="#36b8f4" strokeOpacity="0.45" />
            <path d="M16 32L12 40L24 32" fill="#172b42" stroke="#36b8f4" strokeOpacity="0.45" strokeLinejoin="round" />
            <circle cx="19" cy="19" r="2.2" fill="#c6f36b" />
            <circle cx="26" cy="19" r="2.2" fill="#36b8f4" />
            <circle cx="33" cy="19" r="2.2" fill="#c6f36b" />
            <circle cx="49" cy="31" r="7" fill="#ff647c" />
            <path d="M45 27.5C47.5 30 47.5 32 45 34.5M53 27.5C50.5 30 50.5 32 53 34.5" stroke="#fff" strokeWidth="1.1" strokeLinecap="round" />
          </svg>
        </div>
        <b>The conversation starts here</b>
        <small>Accepted fan messages appear live.</small>
      </div>}
    </div>
    {user?.role === 'Fan' ? <form className="chat-compose" onSubmit={onSend}><label className="sr-only" htmlFor="fan-message">Your chat message</label><input id="fan-message" maxLength={300} placeholder="Add your voice to the stands…" value={text} onChange={(event) => onText(event.target.value)} disabled={busy} /><button className="send-button" disabled={busy || !text.trim()} aria-label="Send message">{busy ? '…' : '↑'}</button></form> : <p className="auth-hint">Sign in with a Fan account to join the conversation.</p>}{feedback && <p className={`form-feedback ${feedback.kind || ''}`} role="status">{feedback.text}</p>}</section>;
}

const ASK_SUGGESTIONS = ['Who is the top scorer?', 'How many wickets have fallen?', 'What is the current run rate?'];
function AskPanel({ question, setQuestion, answer, busy, error, onAsk, onQuickAsk }) {
  return <section className="panel ask-panel"><div className="panel-head"><div><span className="panel-index">MATCH INTELLIGENCE</span><h2>Ask the Match</h2></div><span className="ask-spark" aria-hidden="true">✳</span></div><p className="ask-description">Ask for a fact from the stored scorecard. Answers stay grounded in recorded match data.</p><div className="ask-chips" aria-label="Suggested questions">{ASK_SUGGESTIONS.map((item) => <button key={item} type="button" className="ask-chip" disabled={busy} onClick={() => onQuickAsk(item)}>{item}</button>)}</div><form className="ask-form" onSubmit={onAsk}><label className="sr-only" htmlFor="match-question">Question about this match</label><input id="match-question" maxLength={300} placeholder="Who is the top scorer?" value={question} onChange={(event) => setQuestion(event.target.value)} /><button disabled={busy || !question.trim()}>{busy ? 'Checking…' : 'Ask'}<span aria-hidden="true">↗</span></button></form>{busy && <div className="ask-loading" role="status"><span className="loader" aria-hidden="true" /><span>Analyzing recorded match data…</span></div>}{error && <p className="form-feedback error" role="status">{error}</p>}{answer && !busy ? <div className="answer-box" role="status"><span>MATCH INTELLIGENCE · GROUNDED</span><p>{answer}</p></div> : !busy && !error ? <p className="ask-empty-hint">Select a prompt above or ask a question about the current match.</p> : null}</section>;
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
          setMatch((old) => {
            if (!old) return old;
            const nextScore = (old.score || 0) + ballTotal(item);
            const nextWickets = Math.min(10, (old.wickets || 0) + Number(Boolean(item.wicket)));
            const nextLegal = (old.legalBalls || 0) + Number(Boolean(item.legal));
            return {
              ...old,
              score: nextScore,
              wickets: nextWickets,
              legalBalls: nextLegal,
              runRate: nextLegal ? Number((nextScore / (nextLegal / 6)).toFixed(2)) : 0,
              status: nextWickets >= 10 ? 'completed' : 'live',
              currentBatter: item.batter || old.currentBatter,
              currentBowler: item.bowler || old.currentBowler,
            };
          });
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
  const runAsk = async (rawQuestion) => {
    const clean = rawQuestion.trim();
    if (!clean) return;
    setAskBusy(true); setAskError(''); setAnswer('');
    try { setAnswer((await api(`/matches/${encodeURIComponent(matchId)}/ask`, { method: 'POST', body: JSON.stringify({ question: clean }) })).answer); }
    catch (error) { setAskError(error.message); }
    finally { setAskBusy(false); }

  };
  const submitQuestion = async (event) => { event.preventDefault(); await runAsk(question); };
  const quickAsk = async (preset) => { setQuestion(preset); await runAsk(preset); };
  useEffect(() => {
    if (match?.simulatorStatus) setSimulatorStatus(match.simulatorStatus);
    else if (match && (match.status === 'completed' || (match.wickets ?? 0) >= 10)) setSimulatorStatus('completed');
  }, [match]);
  const controlSimulator = async (action) => {
    setSimulatorBusy(true); setSimulatorFeedback('');
    try {
      const endpoint = action === 'reset' ? '/matches/demo/reset' : `/matches/demo/simulate${action === 'stop' ? '/stop' : ''}`;
      const result = await api(endpoint, { method: 'POST' });
      setSimulatorStatus(result.status);
      setSimulatorFeedback(result.reason || (result.status === 'running' ? 'Simulator running. Deliveries are saved and broadcast every 3 seconds.' : 'Simulator stopped.'));
      if (action === 'reset') {
        setBalls([]);
        lastSeq.current = 0;
        setPrediction(null);
        setPredictionFeedback('');
        setAnswer('');
        setAskError('');
      }
      await loadMatch(true);
    } catch (error) {
      setSimulatorStatus('error');
      setSimulatorFeedback(`Simulator error: ${error.message}`);
    } finally {
      setSimulatorBusy(false);
    }
  };

  const chooseMatch = (id) => { setMatchId(id); setView('commentary'); };
  const renderPanel = () => {
    if (view === 'commentary') return <CommentaryPanel balls={currentBalls} loading={loading && !currentBalls.length} error={matchError} liveState={liveState} />;
    if (view === 'scorecard') return <ScorecardPanel balls={balls} match={match || {}} user={user} matchId={matchId} />;
    if (view === 'playing-xi') return <PlayingXIPanel match={match || {}} />;
    if (view === 'predictions') return <PredictionsPanel match={match || {}} balls={balls} user={user} leaderboard={leaderboard} prediction={prediction} onSubmit={submitPrediction} busy={predictionBusy} feedback={predictionFeedback} onLeaderboard={() => loadMatch(true)} />;
    if (view === 'leaderboard') return <LeaderboardPanel leaderboard={leaderboard} loading={loading} error={leaderboardError} />;
    return <ChatPanel user={user} messages={messages} connection={liveState} busy={chatBusy} feedback={chatFeedback} text={chatText} onText={setChatText} onSend={submitChat} />;
  };

  return <div className="app-shell" id="top">{loading && <LoadingStage label="Preparing your match..." />}<Header user={user} onAccount={() => user ? signOut() : setAuthOpen(true)} /><main className="page-shell">
    <div className="masthead"><div><div className="masthead-eyebrow"><span /> REAL-TIME CRICKET, IN FULL</div><h1>Midnight <em>Arena</em></h1><p>Every delivery has a story. Stay for all of it.</p></div><MatchPicker matches={matches} value={matchId} onChange={chooseMatch} /></div>
    {match ? <ScoreHero match={match} liveState={liveState} balls={latestOverBalls} /> : !loading ? <section className="match-unavailable"><span className="unavailable-icon">!</span><div><b>Match data unavailable</b><p>{matchError || 'No match data is available. Check the service connection or seed the demo match.'}</p></div><button onClick={() => loadMatch()}>Retry</button></section> : null}
    {user?.role === 'Admin' && matchId === 'demo' && <section className="admin-simulator" aria-label="Admin simulator controls">
      <div className="sim-meta"><b>DEMO SIMULATOR</b><span className={`sim-status sim-status-${simulatorStatus}`}><i />{simulatorStatus === 'completed' ? 'Innings completed (10 wickets)' : simulatorStatus === 'running' ? 'Running' : simulatorStatus === 'error' ? 'Error' : simulatorStatus === 'stopped' ? 'Stopped' : 'Checking…'}</span></div>
      <div className="sim-actions">
        <button className="sim-btn sim-btn-start" disabled={simulatorBusy || simulatorStatus === 'running' || simulatorStatus === 'completed'} onClick={() => controlSimulator('start')}>{simulatorBusy && simulatorStatus !== 'running' ? 'Starting…' : 'Start simulator'}</button>
        <button className="sim-btn sim-btn-stop" disabled={simulatorBusy || simulatorStatus !== 'running'} onClick={() => controlSimulator('stop')}>{simulatorBusy && simulatorStatus === 'running' ? 'Stopping…' : 'Stop simulator'}</button>
        <button className="sim-btn sim-btn-reset" disabled={simulatorBusy} onClick={() => controlSimulator('reset')}>Reset match</button>
      </div>
      {simulatorFeedback && <p className="sim-feedback" role="status">{simulatorFeedback}</p>}
    </section>}
    <SectionNav active={view} onChange={setView} />
    <div className="content-grid"><div className="main-column">{renderPanel()}</div><aside className="right-rail"><AskPanel question={question} setQuestion={setQuestion} answer={answer} busy={askBusy} error={askError} onAsk={submitQuestion} onQuickAsk={quickAsk} />
      <section className="rail-card account-card"><div className="rail-card-head"><span className="panel-index">YOUR MATCH ACCESS</span><span className="rail-badge" aria-hidden="true">◎</span></div>{user ? <><h3>In the stands.</h3><p>Signed in as <b>{user.name}</b> · <b>{user.role}</b></p><button className="rail-link" onClick={signOut}>Sign out <span>↗</span></button></> : <><h3>Bring your voice.</h3><p>Join the live chat and put your cricket instincts on the leaderboard.</p><button className="rail-link" onClick={() => setAuthOpen(true)}>Fan sign in <span>↗</span></button></>}</section>
      <section className="rail-card legend-card"><div className="rail-card-head"><span className="panel-index">THE BALL MARKERS</span><span className="rail-badge" aria-hidden="true">●</span></div><div className="legend-row"><i className="legend-dot boundary" /><span>Boundary</span><small>4 / 6</small></div><div className="legend-row"><i className="legend-dot wicket" /><span>Wicket</span><small>Out</small></div><div className="legend-row"><i className="legend-dot extra" /><span>Extra</span><small>Wd / Nb / Bye</small></div></section>
    </aside></div><footer className="site-footer"><Brand variant="footer" /><p>Built around the moments between the numbers.</p><span>LIVE MATCH CENTRE <i /></span></footer>
  </main><AuthDialog open={authOpen} onClose={() => { setAuthOpen(false); setAuthError(''); }} onAuth={handleAuth} busy={authBusy} error={authError} /></div>;
}

createRoot(document.getElementById('root')).render(<React.StrictMode><App /></React.StrictMode>);


