// Monte Carlo simulation of the rest of the week (spec, "Core logic: Simulation").
// Each run, per team:
// - Day-to-day players draw how many games they miss (most play; some miss one or more
//   in a row, so a DTD absence carries across days instead of being a fresh coin flip).
// - Any player can get hurt in a game (INJURY_RATE per game): he scores part of that game
//   and misses the rest of the week. Healthy players also sit now and then (rest).
// - Each game that's played is a normal draw around the projection (31% spread, at least
//   9 points). Each day the players who play are put into the open slots by position,
//   best projection first.
// - A shared per-team factor scales the team's remaining points.
// Records H2H wins, top-N finishes and the spread of final scores. Runs in a Web Worker.

import { dayPool } from './model.js';

// Settings below were calibrated by replaying completed weeks 5-8 (20 matchups, forecasts
// made at the start of each week, Wednesday and Friday; scratch backtest, Dec 2026).
/** Team-level spread on remaining points (shared within a team for the week). */
export const TEAM_SD = 0.13;
export const RUNS = 10000;
/** Chance a player gets hurt in any one game and misses the rest of the week. */
export const INJURY_RATE = 0.035;
/** Chance a healthy player plays a scheduled game (rest days, late scratches). */
const HEALTHY_PLAYS = 0.97;
/** Day-to-day: chance he plays his next game; after a miss, chance he misses the next one too. */
const DTD_PLAYS = 0.7;
const DTD_MISS_AGAIN = 0.5;
const DTD_STATUS = new Set(['DAY_TO_DAY', 'QUESTIONABLE', 'DOUBTFUL']);

/**
 * Builds the simulation input for one team from its per-day rosters. Players are given
 * a team-local index so injuries can carry from one day to the next.
 * @param {number} actual   points already scored this week (live)
 * @param {{sp: number, players: object[]}[]} days   today and the days ahead
 */
export function teamInput(id, opp, actual, days, ctx) {
  const index = new Map();
  const dtd = [];
  const pi = (pid, status) => {
    if (!index.has(pid)) {
      index.set(pid, index.size);
      if (DTD_STATUS.has(status)) dtd.push(index.get(pid));
    }
    return index.get(pid);
  };
  const out = {
    id,
    opp,
    actual,
    days: days.map(({ sp, players }) => {
      const pool = dayPool(players, sp, ctx);
      return {
        nSlots: pool.open.length,
        cands: pool.cands.map((c) => ({ pi: pi(c.id, c.status), mean: c.mean, fits: c.fits, play: c.custom ? c.chance : null })),
        live: pool.live.map((l) => ({ pi: pi(l.id), mean: l.mean, rem: l.rem })),
      };
    }),
  };
  out.nPlayers = index.size;
  out.dtd = dtd;
  return out;
}

/**
 * The simulation itself. Self-contained (no outside references) so it can be shipped to
 * a worker as source text.
 * @param {{teams: object[], cut: number, runs: number, teamSd: number, seed: number,
 *   injuryRate: number, healthyPlays: number, dtdPlays: number, dtdMissAgain: number}} input
 * @returns {{win, top, mean, q, margin, runs}} per team id: win / top-N chance, mean final,
 *   q = final-score percentiles [5, 10, 25, 50, 75, 90, 95], margin = histogram of
 *   (team minus opponent) as {lo, step, counts}
 */
export function simulate(input) {
  const { teams, cut, runs, teamSd, injuryRate, healthyPlays, dtdPlays, dtdMissAgain } = input;
  const gameSd = input.gameSd ?? 0.31;
  const scale = input.projScale ?? 1;
  let seed = input.seed >>> 0 || 1;
  const rand = () => {
    // mulberry32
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
  const sd = (m) => Math.max(9, gameSd * m);

  const n = teams.length;
  const idx = new Map(teams.map((t, i) => [t.id, i]));
  const oppIdx = teams.map((t) => (idx.has(t.opp) ? idx.get(t.opp) : -1));
  const wins = new Float64Array(n);
  const tops = new Float64Array(n);
  const sums = new Float64Array(n);
  const totals = new Float64Array(n);
  const sorted = new Float64Array(n);
  const all = new Float64Array(n * runs); // every run's final score, for the spread

  // Reusable buffers: slot matching, and per-player state for one team-week.
  const maxSlots = Math.max(1, ...teams.flatMap((t) => t.days.map((d) => d.nSlots)));
  const maxPlayers = Math.max(1, ...teams.map((t) => t.nPlayers || 0));
  const holder = new Int32Array(maxSlots);
  const seen = new Uint8Array(maxSlots);
  const hurt = new Uint8Array(maxPlayers);
  const missLeft = new Int32Array(maxPlayers);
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
      hurt.fill(0);
      missLeft.fill(0);
      for (const p of team.dtd || []) {
        if (rand() < dtdPlays) continue;
        let k = 1;
        while (rand() < dtdMissAgain) k++;
        missLeft[p] = k;
      }
      let rest = 0;
      for (const day of team.days) {
        for (const l of day.live) {
          let pts = Math.max(0, scale * l.mean * l.rem + normal() * sd(l.mean) * Math.sqrt(l.rem));
          if (rand() < injuryRate * l.rem) {
            hurt[l.pi] = 1;
            pts *= rand();
          }
          rest += pts;
        }
        cands = day.cands;
        holder.fill(-1, 0, day.nSlots);
        let placed = 0;
        for (let ci = 0; ci < cands.length && placed < day.nSlots; ci++) {
          const c = cands[ci];
          if (hurt[c.pi]) continue;
          if (missLeft[c.pi] > 0) {
            missLeft[c.pi]--;
            continue;
          }
          if (rand() >= (c.play ?? healthyPlays)) continue; // rests (or the user's play chance)
          seen.fill(0, 0, day.nSlots);
          if (!tryPlace(ci)) continue;
          placed++;
          let pts = Math.max(0, scale * c.mean + normal() * sd(c.mean));
          if (rand() < injuryRate) {
            hurt[c.pi] = 1;
            pts *= rand();
          }
          rest += pts;
        }
      }
      const factor = Math.max(0.3, 1 + normal() * teamSd);
      totals[ti] = team.actual + rest * factor;
      sums[ti] += totals[ti];
      all[ti * runs + run] = totals[ti];
    }
    for (let ti = 0; ti < n; ti++) {
      const o = oppIdx[ti];
      if (o >= 0) wins[ti] += totals[ti] > totals[o] ? 1 : totals[ti] === totals[o] ? 0.5 : 0;
    }
    if (cut > 0 && cut <= n) {
      sorted.set(totals);
      sorted.sort();
      const line = sorted[n - cut];
      for (let ti = 0; ti < n; ti++) if (totals[ti] >= line) tops[ti]++;
    }
  }

  const PCTS = [0.05, 0.1, 0.25, 0.5, 0.75, 0.9, 0.95];
  const quant = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(p * arr.length))];
  const out = { win: {}, top: {}, mean: {}, q: {}, margin: {}, runs };
  teams.forEach((t, i) => {
    out.win[t.id] = wins[i] / runs;
    out.top[t.id] = tops[i] / runs;
    out.mean[t.id] = sums[i] / runs;
    const mine = all.slice(i * runs, (i + 1) * runs).sort();
    out.q[t.id] = PCTS.map((p) => quant(mine, p));
    const o = oppIdx[i];
    if (o < 0) return;
    const diff = new Float64Array(runs);
    for (let r = 0; r < runs; r++) diff[r] = all[i * runs + r] - all[o * runs + r];
    const ds = diff.slice().sort();
    const lo0 = quant(ds, 0.005);
    const hi0 = quant(ds, 0.995);
    // About 80 bins on a round step; zero sits on a bin edge.
    const raw = Math.max(1, (hi0 - lo0) / 80);
    const mag = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 1.5, 2, 2.5, 5, 10]
      .map((m) => m * mag)
      .reduce((best, x) => (Math.abs(Math.log(x / raw)) < Math.abs(Math.log(best / raw)) ? x : best));
    const lo = Math.floor(lo0 / step) * step;
    const counts = new Array(Math.max(1, Math.ceil((hi0 - lo) / step))).fill(0);
    for (let r = 0; r < runs; r++) {
      const b = Math.floor((diff[r] - lo) / step);
      counts[Math.max(0, Math.min(counts.length - 1, b))]++;
    }
    out.margin[t.id] = { lo, step, counts, median: quant(ds, 0.5), q10: quant(ds, 0.1), q90: quant(ds, 0.9) };
  });
  return out;
}

/** The fixed model settings that go with every simulation input. */
export const SIM_PARAMS = {
  runs: RUNS,
  gameSd: 0.31,
  projScale: 1,
  teamSd: TEAM_SD,
  injuryRate: INJURY_RATE,
  healthyPlays: HEALTHY_PLAYS,
  dtdPlays: DTD_PLAYS,
  dtdMissAgain: DTD_MISS_AGAIN,
};

const workerUrls = new Map(); // simulation function -> Blob URL of its worker

/**
 * Runs a self-contained simulation function (`simulate` by default) in a Web Worker
 * built from its own source, so no extra file or permission is needed; falls back to
 * running it here if workers are blocked.
 */
export function runSimulation(input, fn = simulate) {
  return new Promise((resolve, reject) => {
    let worker;
    try {
      if (!workerUrls.has(fn)) {
        workerUrls.set(
          fn,
          URL.createObjectURL(
            new Blob([`const run = ${fn.toString()};\nonmessage = (e) => postMessage(run(e.data));`], { type: 'text/javascript' }),
          ),
        );
      }
      worker = new Worker(workerUrls.get(fn));
    } catch {
      try {
        resolve(fn(input));
      } catch (err) {
        reject(err);
      }
      return;
    }
    worker.onmessage = (e) => {
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      try {
        resolve(fn(input));
      } catch {
        reject(new Error(e.message || 'simulation failed'));
      }
    };
    worker.postMessage(input);
  });
}
