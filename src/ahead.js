// Projection for a matchup week that hasn't started, from today's rosters.
//
// Each run, day by day: every player with an NBA game who isn't ruled out may miss it
// (risk.js: his own miss rate, rising with distance, in spells that carry from game to
// game); the ones who play fill the starting slots by position, best projection first;
// each game is a normal draw (31% spread, at least 9 points). Open slots get a streamer
// now and then (managers add free agents during the week). A team-level factor covers
// form, trades and pickups the roster doesn't show yet.
//
// Today's injuries: a player listed out counts from ESPN's expected return date (0.45
// on the day, 0.75 for the week after); with no date, from LONG_OUT_DAYS from today.
// Day-to-day players play at 0.75 for the next week. IR players come back the same way.
//
// Checked against weeks 5-8 (forecasts from the rosters one and two weeks before; 20
// matchups each): average error per team-week 129 points one week out, 131 two weeks out
// (the old weekly projection: 132 and 139, and 76-84 points too low because it never
// expected streamers). Head-to-head picks 12/20 and 10/20: results that far out are close
// to a coin flip, so the win chances stay modest.

import { dayPool } from './model.js';
import { returnSpOf } from './injuries.js';
import { LONG_OUT_DAYS } from './season.js';
import { missHistory, relativeRisks, missChance, MISS_AGAIN } from './risk.js';

const BENCH = 12;
const IR = 13;
const UNAVAILABLE = new Set(['OUT', 'INJURY_RESERVE', 'SUSPENSION']);
const DTD = new Set(['DAY_TO_DAY', 'QUESTIONABLE', 'DOUBTFUL']);

/** Chance an open slot-day gets a streamer, and his expected points. */
export const STREAM_FILL = 0.08;
export const STREAM_PTS = 22;
/** Team-level spread: one week out, and two or more. */
export const AHEAD_SD = [0.18, 0.22];
export const AHEAD_RUNS = 5000;
/** After a return, this many days at the returning play chance. */
const RETURN_DAYS = 7;
const RETURN_MISS = 0.25;

/** Relative injury risk for every rostered player in the league, from their history. */
export function leagueRisks(rosters, proSchedule, currentSp) {
  const hist = [...rosters.values()].flat().map((p) => ({ id: p.id, ...missHistory(p, proSchedule, currentSp) }));
  return relativeRisks(hist);
}

/**
 * When a player listed out (or on IR) is expected back: ESPN's return date, else
 * LONG_OUT_DAYS from today. Healthy players on IR: today.
 */
export function backOn(p, currentSp) {
  if (!UNAVAILABLE.has(p.injuryStatus)) return currentSp;
  return returnSpOf(p.id) ?? currentSp + LONG_OUT_DAYS;
}

/** A player as he counts on day `sp`: off IR (managers activate the healthy), back from a long absence. */
function asOf(p, sp, currentSp) {
  let q = p;
  if (p.slotId === IR) q = { ...q, slotId: BENCH };
  if (UNAVAILABLE.has(p.injuryStatus) && returnSpOf(p.id) == null && sp >= currentSp + LONG_OUT_DAYS) q = { ...q, injuryStatus: 'ACTIVE' };
  return q;
}

/** Chance `p` misses a game on day `sp` that the roster model lets him play. */
export function missOn(p, cand, sp, currentSp, rr) {
  const base = missChance(sp - currentSp, rr);
  if (UNAVAILABLE.has(p.injuryStatus)) {
    const back = backOn(p, currentSp);
    return sp - back < RETURN_DAYS ? Math.max(base, sp === back ? 1 - cand.chance : RETURN_MISS) : base;
  }
  if (DTD.has(p.injuryStatus) && sp - currentSp < RETURN_DAYS) return Math.max(base, 1 - cand.chance);
  // The user's own play chance (options page) or a back-to-back rest.
  if (cand.custom) return Math.max(base, 1 - cand.chance);
  return base;
}

/**
 * Simulation input for one future week.
 * @param {{id: number, opp: number, players: object[]}[]} teams   today's rosters
 * @param {number[]} days   the week's scoring periods (all after today)
 * @param {Map<number, number>} risks   player id -> relative risk
 */
export function aheadInput(teams, days, ctx, risks) {
  const { currentSp } = ctx;
  const weeksOut = days[0] - currentSp < 7 ? 0 : 1;
  return {
    teams: teams.map(({ id, opp, players }) => {
      const index = new Map();
      const byId = new Map(players.map((p) => [p.id, p]));
      const out = {
        id,
        opp,
        days: days.map((sp) => {
          const pool = dayPool(players.map((p) => asOf(p, sp, currentSp)), sp, { ...ctx, now: 0 });
          return {
            nSlots: pool.open.length,
            cands: pool.cands.map((c) => {
              if (!index.has(c.id)) index.set(c.id, index.size);
              return { pi: index.get(c.id), mean: c.mean, fits: c.fits, miss: missOn(byId.get(c.id), c, sp, currentSp, risks.get(c.id) ?? 1) };
            }),
          };
        }),
      };
      out.playerIds = [...index.keys()];
      return out;
    }),
    teamSd: AHEAD_SD[weeksOut],
    missAgain: MISS_AGAIN,
    streamFill: STREAM_FILL,
    streamPts: STREAM_PTS,
    gameSd: 0.31,
    runs: AHEAD_RUNS,
  };
}

/**
 * The simulation. Self-contained (no outside references) so it can run in a worker.
 * @returns {{win, top, mean, q, games, playerGames, runs}} per team id; q = final-score
 *   percentiles [5, 10, 25, 50, 75, 90, 95]; games = average games counted; playerGames
 *   = average games each player (in playerIds order) counts
 */
export function simulateAhead(input) {
  const { teams, cut, runs, teamSd, missAgain, streamFill, streamPts, gameSd } = input;
  let seed = input.seed >>> 0 || 1;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) >>> 0;
    let t = seed;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  let spare = null;
  const normal = () => {
    if (spare != null) {
      const s = spare;
      spare = null;
      return s;
    }
    let u = 0;
    while (u === 0) u = rand();
    const v = rand();
    const r = Math.sqrt(-2 * Math.log(u));
    spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };

  const n = teams.length;
  const idx = new Map(teams.map((t, i) => [t.id, i]));
  const oppIdx = teams.map((t) => (idx.has(t.opp) ? idx.get(t.opp) : -1));
  const maxSlots = Math.max(1, ...teams.flatMap((t) => t.days.map((d) => d.nSlots)));
  const maxPlayers = Math.max(1, ...teams.map((t) => t.playerIds.length));
  const holder = new Int32Array(maxSlots);
  const seen = new Uint8Array(maxSlots);
  const state = new Int8Array(maxPlayers); // -1 not seen yet, 0 played last game, 1 missed it
  const all = new Float64Array(n * runs);
  const games = new Float64Array(n);
  const pGames = teams.map((t) => new Float64Array(t.playerIds.length));
  const wins = new Float64Array(n);
  const tops = new Float64Array(n);
  const sorted = new Float64Array(n);
  let cands = null;
  const tryPlace = (ci) => {
    const fits = cands[ci].fits;
    for (let k = 0; k < fits.length; k++) {
      const si = fits[k];
      if (seen[si]) continue;
      seen[si] = 1;
      if (holder[si] === -1 || tryPlace(holder[si])) {
        holder[si] = ci;
        return true;
      }
    }
    return false;
  };

  for (let run = 0; run < runs; run++) {
    for (let ti = 0; ti < n; ti++) {
      const team = teams[ti];
      state.fill(-1);
      let total = 0;
      for (const day of team.days) {
        cands = day.cands;
        holder.fill(-1, 0, day.nSlots);
        let placed = 0;
        for (let ci = 0; ci < cands.length && placed < day.nSlots; ci++) {
          const c = cands[ci];
          const m = c.miss;
          // Spells: after a miss, missAgain; after a game, the onset rate that keeps his
          // overall miss chance at m.
          const p = state[c.pi] === 1 ? Math.max(m, missAgain) : state[c.pi] === 0 ? Math.min(1, (m * (1 - missAgain)) / Math.max(1e-6, 1 - m)) : m;
          const missed = rand() < p;
          state[c.pi] = missed ? 1 : 0;
          if (missed) continue;
          seen.fill(0, 0, day.nSlots);
          if (!tryPlace(ci)) continue;
          placed++;
          pGames[ti][c.pi]++;
          total += Math.max(0, c.mean + normal() * Math.max(9, gameSd * c.mean));
        }
        for (let k = placed; k < day.nSlots; k++) {
          if (rand() < streamFill) {
            total += Math.max(0, streamPts + normal() * 9);
            placed++;
          }
        }
        games[ti] += placed;
      }
      all[ti * runs + run] = total * Math.max(0.3, 1 + normal() * teamSd);
    }
    for (let ti = 0; ti < n; ti++) {
      const o = oppIdx[ti];
      const a = all[ti * runs + run];
      if (o >= 0) {
        const b = all[o * runs + run];
        wins[ti] += a > b ? 1 : a === b ? 0.5 : 0;
      }
      sorted[ti] = a;
    }
    if (cut > 0 && cut <= n) {
      sorted.sort();
      const line = sorted[n - cut];
      for (let ti = 0; ti < n; ti++) if (all[ti * runs + run] >= line) tops[ti]++;
    }
  }

  const PCTS = [0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95];
  const out = { win: {}, top: {}, mean: {}, q: {}, games: {}, playerGames: {}, runs };
  teams.forEach((t, i) => {
    const mine = all.slice(i * runs, (i + 1) * runs).sort();
    out.mean[t.id] = mine.reduce((s, x) => s + x, 0) / runs;
    out.q[t.id] = PCTS.map((p) => mine[Math.min(runs - 1, Math.floor(p * runs))]);
    out.win[t.id] = wins[i] / runs;
    out.top[t.id] = tops[i] / runs;
    out.games[t.id] = games[i] / runs;
    out.playerGames[t.id] = [...pGames[i]].map((g) => g / runs);
  });
  return out;
}
