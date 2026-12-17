// Per-game projection adjustments for the player card's This Week tiles:
//
//   game projection = per-game projection (projectPlayer)
//                     x teammates factor (rotation minutes missing that day)
//                     x opponent factor (fantasy points the opponent allows)
//
// Both were fit and checked against this season's games (days 30-57, 3,400 games of the
// 430 most-owned players, each projected only from data before that day). Home/away,
// back-to-backs and recent-minutes trends were tested too and made projections worse.

/** Per rotation minute missing: +0.18%. Centred on the typical game (24 min missing). */
export const MISSING_PER_MIN = 0.0018;
export const MISSING_TYPICAL = 24;
/** Rotation player: 15+ minutes a game over his last 15 days, played in the last 10. */
const ROTATION_MIN = 15;
const RECENT_DAYS = 15;
const ACTIVE_DAYS = 10;
/** Opponent ratings: last 60 days, pulled halfway back to average (small samples). */
export const OPP_DAYS = 60;
export const OPP_WEIGHT = 0.5;
const FACTOR_RANGE = [0.85, 1.3];

const clamp = (x) => Math.min(FACTOR_RANGE[1], Math.max(FACTOR_RANGE[0], x));
const played = (st) => (st?.stats?.['42'] || 0) > 0;

/** Per-day lines (split 5, actual) this season, keyed by scoring period. */
export function dayLines(player, season) {
  return new Map(
    (player?.stats || [])
      .filter((st) => st.statSourceId === 0 && st.statSplitTypeId === 5 && st.scoringPeriodId && (st.seasonId ?? season) === season)
      .map((st) => [st.scoringPeriodId, st]),
  );
}

/**
 * Teammates who are in the rotation as of day `ref`: id -> average minutes over their
 * games in the 15 days before it. `mates` are kona_playercard players with day lines.
 */
export function rotation(mates, season, ref) {
  const out = new Map();
  for (const p of mates) {
    const games = [...dayLines(p, season).values()].filter((st) => st.scoringPeriodId < ref && played(st));
    const recent = games.filter((st) => st.scoringPeriodId >= ref - RECENT_DAYS);
    const last = Math.max(0, ...games.map((st) => st.scoringPeriodId));
    if (recent.length < 2 || last < ref - ACTIVE_DAYS) continue;
    const min = recent.reduce((a, st) => a + (st.stats['40'] || 0), 0) / recent.length;
    if (min >= ROTATION_MIN) out.set(p.id, { min, name: p.fullName, lines: dayLines(p, season), player: p });
  }
  return out;
}

/** Projection multiplier for `missingMin` rotation minutes out that day. */
export const teammatesFactor = (missingMin) => clamp(1 + MISSING_PER_MIN * (missingMin - MISSING_TYPICAL));

/**
 * Opponent factor per NBA team: fantasy points its opponents scored per game against it
 * over the last 60 days (top owned players only), relative to the league average, then
 * pulled halfway to 1. `players` are kona_playercard players; `proTeams` from the schedule.
 */
export function opponentFactors(players, proTeams, season, beforeSp) {
  const oppOf = new Map(); // `${team}|${sp}` -> opponent
  const games = new Map(); // team -> games played in the window
  for (const t of proTeams) {
    for (const [sp, gs] of Object.entries(t.proGamesByScoringPeriod || {})) {
      const g = gs?.[0];
      if (!g || +sp >= beforeSp || +sp < beforeSp - OPP_DAYS) continue;
      oppOf.set(`${t.id}|${sp}`, g.homeProTeamId === t.id ? g.awayProTeamId : g.homeProTeamId);
      games.set(t.id, (games.get(t.id) || 0) + 1);
    }
  }
  const allowed = new Map();
  for (const p of players) {
    for (const st of dayLines(p, season).values()) {
      if (!played(st)) continue;
      const opp = oppOf.get(`${st.proTeamId ?? p.proTeamId}|${st.scoringPeriodId}`);
      if (opp != null) allowed.set(opp, (allowed.get(opp) || 0) + (st.appliedTotal || 0));
    }
  }
  const perGame = new Map([...allowed].filter(([t]) => games.get(t)).map(([t, v]) => [t, v / games.get(t)]));
  const avg = [...perGame.values()].reduce((a, b) => a + b, 0) / (perGame.size || 1);
  return new Map([...perGame].map(([t, v]) => [t, clamp(1 + OPP_WEIGHT * (v / avg - 1))]));
}

// Opponent factors take a 7 MB download, so they're kept in chrome.storage.local per day.
const STORE_KEY = 'efbh-opp-factors';

async function stored() {
  try {
    return (await chrome.storage.local.get(STORE_KEY))[STORE_KEY] || null;
  } catch {
    return null; // not running as the extension (tests)
  }
}

/** Opponent factors for this league's season as of today: Map proTeamId -> factor. */
export async function loadOpponentFactors(lg) {
  const key = `${lg.api.leagueId}|${lg.api.season}|${lg.currentSp}`;
  const hit = await stored();
  if (hit?.key === key) return new Map(hit.factors);
  const [json, schedule] = await Promise.all([lg.api.topDayLines(lg.currentSp), lg.api.schedule()]);
  const factors = opponentFactors(
    (json.players || []).map((e) => e.player).filter(Boolean),
    schedule.settings?.proTeams || [],
    lg.api.season,
    lg.currentSp,
  );
  try {
    await chrome.storage.local.set({ [STORE_KEY]: { key, factors: [...factors] } });
  } catch {
    /* not running as the extension */
  }
  return factors;
}
