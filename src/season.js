// Playoff odds: Monte Carlo over the rest of the regular season.
//
// Each remaining week, every team's score is drawn around its projection for that week:
// - The week in progress: points already scored plus what the current roster is expected
//   to add (games left, injuries, live games), with spread on the part still to come.
// - Weeks ahead: the current roster's expected points, day by day, with each player's
//   NBA schedule and a best lineup by position (the same model as the week views).
//   Players out with an expected return date count from that date; out with no date,
//   from LONG_OUT_DAYS from now; IR players come back the same way. Days more than a
//   week out are discounted for injuries nobody knows about yet (FUTURE_AVAIL).
// Spread: a season-long factor per team (rosters and form change, projections miss) and
// week-to-week noise. Each week gives a head-to-head result, plus a bonus win to the top
// half of the league if the league has that rule. Seeds: wins, then head-to-head record
// among the tied teams, then points for.

/** Week-to-week spread of a team's score, as a share of its projection. */
export const WEEK_SD = 0.13;
/**
 * Spread of a team's whole-season factor: how far its projection can be off for good
 * (trades, pickups, long injuries, form).
 */
export const SEASON_SD = 0.08;
/**
 * Days more than a week ahead count at this share of their expected points: the roster
 * model only knows today's injuries, and over a season new ones always come.
 */
export const FUTURE_AVAIL = 0.92;
/** Spread on the points still to come in the week in progress. */
export const REST_SD = 0.15;
/** A player listed out with no return date is assumed back after this many days. */
export const LONG_OUT_DAYS = 21;
export const SEASON_RUNS = 10000;

/**
 * @param {object} input
 * @param {number[]} input.ids            team ids
 * @param {Record<number, {wins, losses, ties, pf}>} input.record   results so far
 * @param {{a: number, b: number, winner: number|null}[]} input.played   finished H2H games (for tiebreaks)
 * @param {{pairs: [number, number][], mean: Record<number, number>, actual?: Record<number, number>}[]} input.weeks
 *   remaining weeks; for the week in progress `actual` is points so far and `mean` the
 *   expected rest
 * @param {number} input.cut              bonus wins per week (0 = none)
 * @param {number} input.playoffTeams
 * @param {number} input.byes             seeds that skip the first round
 * @param {number} input.runs
 * @param {number} input.seed
 * @returns {{playoff, bye, top, wins, losses, seedDist, runs}} per team id
 */
export function simulateSeason(input) {
  const { ids, record, played, weeks, cut, playoffTeams, byes, runs } = input;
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

  const n = ids.length;
  const at = new Map(ids.map((id, i) => [id, i]));
  // Head-to-head wins between every pair so far (index a*n+b: a's wins over b).
  const h2hBase = new Float64Array(n * n);
  for (const g of played) {
    const a = at.get(g.a);
    const b = at.get(g.b);
    if (a == null || b == null) continue;
    if (g.winner == null) {
      h2hBase[a * n + b] += 0.5;
      h2hBase[b * n + a] += 0.5;
    } else if (g.winner === g.a) h2hBase[a * n + b]++;
    else h2hBase[b * n + a]++;
  }
  const weekPairs = weeks.map((w) => w.pairs.map(([x, y]) => [at.get(x), at.get(y)]).filter(([x, y]) => x != null && y != null));
  const weekMean = weeks.map((w) => ids.map((id) => w.mean[id] ?? 0));
  const weekActual = weeks.map((w) => (w.actual ? ids.map((id) => w.actual[id] ?? 0) : null));

  const playoff = new Float64Array(n);
  const bye = new Float64Array(n);
  const top = new Float64Array(n);
  const winSum = new Float64Array(n);
  const lossSum = new Float64Array(n);
  const seedDist = Array.from({ length: n }, () => new Float64Array(n));
  const wins = new Float64Array(n);
  const losses = new Float64Array(n);
  const pf = new Float64Array(n);
  const factor = new Float64Array(n);
  const score = new Float64Array(n);
  const sorted = new Float64Array(n);
  const h2h = new Float64Array(n * n);
  const order = ids.map((_, i) => i);

  for (let run = 0; run < runs; run++) {
    for (let i = 0; i < n; i++) {
      const r = record[ids[i]];
      wins[i] = r.wins + r.ties / 2;
      losses[i] = r.losses + r.ties / 2;
      pf[i] = r.pf;
      factor[i] = Math.max(0.5, 1 + normal() * SEASON_SD);
    }
    h2h.set(h2hBase);
    for (let w = 0; w < weeks.length; w++) {
      const mean = weekMean[w];
      const actual = weekActual[w];
      for (let i = 0; i < n; i++) {
        score[i] = actual
          ? actual[i] + Math.max(0, mean[i] * (1 + normal() * REST_SD))
          : Math.max(0, mean[i] * factor[i] * (1 + normal() * WEEK_SD));
        pf[i] += score[i];
      }
      for (const [a, b] of weekPairs[w]) {
        const x = score[a] > score[b] ? a : b;
        const y = x === a ? b : a;
        wins[x]++;
        losses[y]++;
        h2h[x * n + y]++;
      }
      if (cut > 0 && cut <= n) {
        sorted.set(score);
        sorted.sort();
        const line = sorted[n - cut];
        for (let i = 0; i < n; i++) {
          if (score[i] >= line) wins[i]++;
          else losses[i]++;
        }
      }
    }
    // Seeds: wins, then head-to-head among the teams tied on wins, then points for.
    order.sort((a, b) => wins[b] - wins[a] || pf[b] - pf[a]);
    for (let s = 0; s < n; ) {
      let e = s + 1;
      while (e < n && wins[order[e]] === wins[order[s]]) e++;
      if (e - s > 1) {
        const group = order.slice(s, e);
        const h2hPct = new Map(
          group.map((a) => {
            let w = 0;
            let g = 0;
            for (const b of group) {
              if (a === b) continue;
              w += h2h[a * n + b];
              g += h2h[a * n + b] + h2h[b * n + a];
            }
            return [a, g ? w / g : 0.5];
          }),
        );
        group.sort((a, b) => h2hPct.get(b) - h2hPct.get(a) || pf[b] - pf[a]);
        for (let k = 0; k < group.length; k++) order[s + k] = group[k];
      }
      s = e;
    }
    for (let s = 0; s < n; s++) {
      const i = order[s];
      seedDist[i][s]++;
      if (s < playoffTeams) playoff[i]++;
      if (s < byes) bye[i]++;
      if (s === 0) top[i]++;
    }
    for (let i = 0; i < n; i++) {
      winSum[i] += wins[i];
      lossSum[i] += losses[i];
    }
  }

  const out = { playoff: {}, bye: {}, top: {}, wins: {}, losses: {}, seedDist: {}, runs };
  ids.forEach((id, i) => {
    out.playoff[id] = playoff[i] / runs;
    out.bye[id] = bye[i] / runs;
    out.top[id] = top[i] / runs;
    out.wins[id] = winSum[i] / runs;
    out.losses[id] = lossSum[i] / runs;
    out.seedDist[id] = [...seedDist[i]].map((c) => c / runs);
  });
  return out;
}

/** Seeds that skip the first round: the bracket is filled up to the next power of two. */
export function byeCount(playoffTeams) {
  if (playoffTeams < 2) return 0;
  const size = 2 ** Math.ceil(Math.log2(playoffTeams));
  return size - playoffTeams;
}
