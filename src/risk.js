// Each player's chance of missing games in the weeks ahead (injury, illness, rest).
//
// Fitted on this season's day lines (scratch backtest, Dec 2026: players 50%+ owned who
// played their team's last game, forecasts from days 12-39, checked on the games 0-28 days
// after):
// - Healthy players miss more games the further out you look, because new injuries come:
//   about 10% of games in the next week, 14% one to three weeks out, 16% two to four.
//   MISS_FAR - MISS_DROP * e^(-days / MISS_DAYS) follows that.
// - Players differ. Each player's own rate is his games missed this season, shrunk
//   toward a prior from last season's games played (SHRINK_GAMES of weight), then square-
//   rooted relative to the league (missing a lot predicts missing more, but less than 1:1).
//   That cut log-loss on games missed from 0.402 to 0.390 (1-3 weeks out) and from 0.443
//   to 0.431 (2-4 weeks out); this season alone or last season alone did worse.
// - Absences come in spells (a missed game is followed by another 68% of the time), so
//   the simulation carries a player's state from one game to the next.

/** Share of games a healthy player misses far ahead; and how much less he misses soon. */
export const MISS_FAR = 0.19;
export const MISS_DROP = 0.13;
export const MISS_DAYS = 14;
/** Chance a player who missed a game misses the next one too. */
export const MISS_AGAIN = 0.68;
/** Weight (in games) of the last-season prior against this season's games. */
const SHRINK_GAMES = 100;
/** Added to miss rates before taking ratios, so a full season doesn't read as zero risk. */
const RATE_FLOOR = 0.05;
const RR_MIN = 0.4;
const RR_MAX = 2.5;

/**
 * Games missed this season and last season's games played, from a player as toPlayer
 * gives it (gp, lastGp) and his NBA team's schedule.
 * @param {{proTeamId: number, gp: number|null, lastGp: number|null}} p
 * @param {Map<number, Record<number, number>>} proSchedule
 * @param {number} beforeSp   count team games before this day
 */
export function missHistory(p, proSchedule, beforeSp) {
  const games = Object.keys(proSchedule.get(p.proTeamId) || {}).filter((sp) => Number(sp) < beforeSp).length;
  const gp = Math.min(games, p.gp ?? 0);
  return { games, missed: games - gp, lastGp: p.lastGp ?? null };
}

/**
 * Relative risk for every player (1 = league average), from their miss history.
 * Normalized so the league's rostered players average 1.
 * @param {{id: number, games: number, missed: number, lastGp: number|null}[]} hist
 * @returns {Map<number, number>} player id -> relative risk
 */
export function relativeRisks(hist) {
  const withGames = hist.filter((h) => h.games > 0);
  const lg = withGames.reduce((n, h) => n + h.missed, 0) / Math.max(1, withGames.reduce((n, h) => n + h.games, 0)) || 0.06;
  const lastRate = (h) => 1 - Math.min(82, h.lastGp) / 82;
  const withLast = hist.filter((h) => h.lastGp != null);
  const lgLast = withLast.reduce((n, h) => n + lastRate(h), 0) / Math.max(1, withLast.length) || 0.25;
  const raw = hist.map((h) => {
    const lastRR = h.lastGp == null ? 1 : (lastRate(h) + RATE_FLOOR) / (lgLast + RATE_FLOOR);
    const own = (h.missed + SHRINK_GAMES * lg * lastRR) / (h.games + SHRINK_GAMES);
    return [h.id, Math.sqrt(own / lg)];
  });
  const mean = raw.reduce((n, [, r]) => n + r, 0) / Math.max(1, raw.length) || 1;
  return new Map(raw.map(([id, r]) => [id, Math.min(RR_MAX, Math.max(RR_MIN, r / mean))]));
}

/** Chance a healthy player with relative risk `rr` misses a game `days` from now. */
export function missChance(days, rr) {
  return Math.min(0.9, (MISS_FAR - MISS_DROP * Math.exp(-Math.max(0, days) / MISS_DAYS)) * rr);
}

/** "1 in 7" style text for a miss rate. */
export function oneIn(p) {
  return p <= 0 ? 'no games' : `1 in ${Math.max(1, Math.round(1 / p))}`;
}
