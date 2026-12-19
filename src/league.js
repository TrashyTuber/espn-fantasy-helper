import { projectPlayer } from './model.js';

// Pure helpers over ESPN's JSON. No fetching, no DOM: easy to test with fixtures.

export const SLOT_NAMES = {
  0: 'PG', 1: 'SG', 2: 'SF', 3: 'PF', 4: 'C', 5: 'G', 6: 'F',
  11: 'UTIL', 12: 'Bench', 13: 'IR',
};
export const BENCH_SLOT = 12;
export const IR_SLOT = 13;

export const POSITION_NAMES = { 1: 'PG', 2: 'SG', 3: 'SF', 4: 'PF', 5: 'C' };

/** Read leagueId / teamId / seasonId from an ESPN fantasy URL. */
export function parsePageUrl(href) {
  const url = new URL(href);
  const num = (k) => {
    const v = url.searchParams.get(k);
    return v && /^\d+$/.test(v) ? Number(v) : null;
  };
  return {
    path: url.pathname,
    leagueId: num('leagueId'),
    teamId: num('teamId'),
    seasonId: num('seasonId'),
    matchupPeriodId: num('matchupPeriodId'),
    scoringPeriodId: num('scoringPeriodId'),
  };
}

/** NBA seasons are named for the year they end: Dec 2026 is season 2027. */
export function guessSeason(now = new Date()) {
  return now.getMonth() >= 7 ? now.getFullYear() + 1 : now.getFullYear();
}

/** The SWID cookie identifies the signed-in ESPN user. */
export function readSwid(cookieString) {
  const m = /(?:^|;\s*)SWID=([^;]+)/.exec(cookieString || '');
  return m ? bareId(decodeURIComponent(m[1])) : null;
}

/** ESPN user ids appear with and without {braces}; compare them bare. */
const bareId = (s) => String(s).replace(/[{}]/g, '').toUpperCase();

/** Find the signed-in user's team: URL teamId wins, else match SWID to owners. */
export function findMyTeam(teams, { teamId, swid }) {
  if (teamId != null) {
    const t = teams.find((x) => x.id === teamId);
    if (t) return t;
  }
  if (swid) {
    const t = teams.find((x) => (x.owners || []).some((o) => bareId(o) === swid));
    if (t) return t;
  }
  return null;
}

export function teamName(team) {
  if (!team) return '?';
  return team.name || [team.location, team.nickname].filter(Boolean).join(' ') || team.abbrev || `Team ${team.id}`;
}

/**
 * proTeamId -> { scoringPeriodId -> game start (ms) } from the NBA schedule view.
 * Only the first game per period is kept (there is never more than one).
 */
export function indexProSchedule(scheduleJson) {
  const out = new Map();
  for (const t of scheduleJson?.settings?.proTeams || []) {
    const byPeriod = {};
    for (const [sp, games] of Object.entries(t.proGamesByScoringPeriod || {})) {
      if (games && games.length) byPeriod[Number(sp)] = games[0].date;
    }
    out.set(t.id, byPeriod);
  }
  return out;
}

/** Local midnight of opening night (scoring period 1). */
export function openingDay(proSchedule) {
  let first = Infinity;
  for (const byPeriod of proSchedule.values()) if (byPeriod[1]) first = Math.min(first, byPeriod[1]);
  if (!Number.isFinite(first)) return null;
  const d = new Date(first);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** Scoring periods are one per calendar day, counted from opening night. */
export function dateOfPeriod(day1, sp) {
  return new Date(day1.getFullYear(), day1.getMonth(), day1.getDate() + sp - 1);
}

/** NBA week of a scoring period: week 1 ends the first Sunday, then Mon-Sun weeks. */
export function nbaWeekOf(day1, sp) {
  const mondayBefore = (day1.getDay() + 6) % 7; // days since Monday
  return Math.floor((sp - 1 + mondayBefore) / 7) + 1;
}

/**
 * Scoring period ids (days) in a matchup period.
 * In weekly leagues (periodTypeId 2) ESPN's matchupPeriods map lists NBA weeks,
 * e.g. {"9":[9]}; a merged matchup (All-Star break) lists several weeks.
 * Otherwise the lists are taken to be scoring periods already.
 */
export function scoringPeriodsFor(settingsJson, matchupPeriodId, { day1, finalScoringPeriod }) {
  const sched = settingsJson?.settings?.scheduleSettings || {};
  const listed = (sched.matchupPeriods || {})[String(matchupPeriodId)] || [];
  if (sched.periodTypeId !== 2) return listed.slice().sort((a, b) => a - b);
  if (!day1) return [];
  const weeks = new Set(listed);
  const out = [];
  for (let sp = 1; sp <= (finalScoringPeriod || 200); sp++) {
    if (weeks.has(nbaWeekOf(day1, sp))) out.push(sp);
  }
  return out;
}

/** Flatten a team's roster entries into the fields the UI needs. */
export function rosterPlayers(team) {
  return (team?.roster?.entries || []).map((e) => toPlayer(e.playerPoolEntry?.player || {}, e.lineupSlotId, e.playerId));
}

/**
 * One raw ESPN player as the model uses it. `slotId` is his lineup slot (free agents:
 * pass the bench slot, where an add lands).
 */
export function toPlayer(p, slotId, fallbackId) {
  const daily = (p.stats || []).filter((st) => st.statSourceId === 0 && st.statSplitTypeId === 5 && st.scoringPeriodId);
  return {
    id: p.id ?? fallbackId,
    name: p.fullName || `#${p.id ?? fallbackId}`,
    proTeamId: p.proTeamId,
    slotId,
    slot: SLOT_NAMES[slotId] ?? String(slotId),
    position: POSITION_NAMES[p.defaultPositionId] ?? '?',
    defaultPositionId: p.defaultPositionId,
    eligibleSlots: p.eligibleSlots || [],
    injuryStatus: p.injuryStatus || (p.injured ? 'INJURED' : 'ACTIVE'),
    // sp -> games played that day (stat 42), from the real stat lines the roster carries.
    played: Object.fromEntries(daily.map((st) => [st.scoringPeriodId, st.stats?.['42'] ?? 0])),
    // sp -> {pts, min, gp} for days with a stat line (today's updates live).
    day: Object.fromEntries(
      daily.map((st) => [st.scoringPeriodId, { pts: st.appliedTotal || 0, min: st.stats?.['40'] || 0, gp: st.stats?.['42'] || 0 }]),
    ),
    proj: projectPlayer(p),
    ...gamesPlayed(p),
  };
}

/** Games played this season and last (null when ESPN has no line), for injury risk. */
function gamesPlayed(p) {
  const totals = (p.stats || []).filter((s) => s.statSourceId === 0 && s.statSplitTypeId === 0 && s.scoringPeriodId === 0);
  // The newest season in any line (ESPN's projections carry the current one even before a game).
  const season = Math.max(0, ...(p.stats || []).map((s) => s.seasonId || 0));
  const gpIn = (yr) => totals.find((s) => s.seasonId === yr)?.stats?.['42'] ?? null;
  return { gp: gpIn(season), lastGp: season ? gpIn(season - 1) : null };
}

/** For each player, which of the given scoring periods their NBA team plays. */
export function gamesInPeriods(players, proSchedule, periods) {
  return players.map((pl) => {
    const byPeriod = proSchedule.get(pl.proTeamId) || {};
    return { ...pl, gamePeriods: periods.filter((sp) => byPeriod[sp]) };
  });
}

/** Scoring period id of a calendar date (one period per day from opening night). */
export function periodOfDate(day1, date) {
  const DAY_MS = 24 * 60 * 60 * 1000;
  const d = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  return Math.round((d - day1) / DAY_MS) + 1;
}

/** Starting slots per day, from league settings (everything except Bench and IR). */
export function startingSlotCount(settingsJson) {
  const counts = settingsJson?.settings?.rosterSettings?.lineupSlotCounts || {};
  return Object.entries(counts)
    .filter(([id]) => Number(id) !== BENCH_SLOT && Number(id) !== IR_SLOT)
    .reduce((n, [, c]) => n + c, 0);
}

/** Normalized name for matching ESPN page text to API names. */
export const normName = (s) =>
  String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

/**
 * Average fantasy points over a player's last `n` games played before `beforeSp`.
 * Uses per-day stat lines (statSplitTypeId 5, actual stats); DNP days have no
 * games-played stat (id 42) and are skipped.
 * @returns {{avg: number, games: number} | null}
 */
export function lastNGamesAverage(player, beforeSp, n = 5) {
  const games = (player?.stats || [])
    .filter((s) => s.statSplitTypeId === 5 && s.statSourceId === 0 && s.scoringPeriodId < beforeSp && s.stats?.['42'] > 0)
    .sort((a, b) => b.scoringPeriodId - a.scoringPeriodId)
    .slice(0, n);
  if (!games.length) return null;
  const total = games.reduce((sum, s) => sum + (s.appliedTotal || 0), 0);
  return { avg: total / games.length, games: games.length };
}

/** The schedule entry for a team's matchup in a matchup period. */
export function findMatchup(matchupsJson, matchupPeriodId, teamId) {
  return (matchupsJson?.schedule || []).find(
    (m) => m.matchupPeriodId === matchupPeriodId && (m.home?.teamId === teamId || m.away?.teamId === teamId),
  );
}

/** Injury statuses that mean the player won't play. */

export { dayGames } from './model.js';

/** Plain-language explanation of a dayGames result, for tooltips. */
export function gamesExplained(g, who = '') {
  const lead = who ? `${who}: ` : '';
  const lines = [
    g.kind === 'final'
      ? `${lead}${g.counted} game${g.counted === 1 ? '' : 's'} played by starters`
      : `${lead}${g.counted} game${g.counted === 1 ? '' : 's'} expected to count (${g.slots} slots, filled by position)`,
  ];
  if (g.kind === 'today') lines.push('Starters whose game has started are locked in');
  if (g.kind !== 'final' && g.expPts) lines.push(`About ${Math.round(g.expPts)} more points expected`);
  if (g.sit) lines.push(`Would sit (no open slot they can fill): ${g.sitNames?.join(', ') || g.sit}`);
  if (g.dtd.length) lines.push(`Day-to-day, counted: ${g.dtd.join(', ')}`);
  if (g.out.length) lines.push(`Out, not counted: ${g.out.join(', ')}`);
  return lines.join('\n');
}

/** How many teams get the weekly win bonus (0 if the league has none). */
export function bonusWinners(settings, teamCount) {
  const t = settings?.settings?.scoringSettings?.scoringEnhancementType;
  if (t === 'WIN_BONUS_TOP_HALF') return Math.floor(teamCount / 2);
  return 0;
}

/**
 * Ranks rows by `pts` (highest first). Ties share a rank (1, 2, 2, 4). With `cut` bonus
 * places, every team scoring at least the cut-th best score is in, so ties at the line
 * all get the bonus. `gap` is points above (+) or below (-) the cut-th place score.
 */
export function rankByPoints(rows, cut) {
  const sorted = [...rows].sort((a, b) => b.pts - a.pts);
  const line = cut > 0 && sorted.length >= cut ? sorted[cut - 1].pts : null;
  return sorted.map((r) => ({
    ...r,
    rank: sorted.findIndex((x) => x.pts === r.pts) + 1,
    inBonus: line != null && r.pts >= line,
    gap: line != null ? r.pts - line : null,
  }));
}

export const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};
