// Win probability over a matchup week, for the FantasyCast line chart.
//
// Two kinds of points, kept in localStorage per league / season / matchup pair:
// - Day points: the odds as they stood at the start of the week and at the end of each
//   finished day. Computed after the fact by rerunning the simulation from that day's
//   final scores with the rosters of the days still to come. Stored for good once made.
// - Live points: each fresh result of the page's own simulation, so the line follows the
//   current day while the page is open (and keeps what it saw when you come back).
//
// Replays use today's projections, and today's injury list with one correction: a player
// who had played by that day counts as healthy then (otherwise a later injury would leak
// into earlier odds). They are an estimate of how the odds stood, not a record.
import { dateOfPeriod } from '../league.js';
import { teamInput, runSimulation, SIM_PARAMS } from '../sim.js';

const VERSION = 1; // bump when the simulation changes enough to redo stored days
const REPLAY_RUNS = 4000;
const LIVE_MIN_GAP_MS = 60 * 1000;
const LIVE_MAX_POINTS = 1500;

const load = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
};
const save = (key, v) => {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* storage full: the line just shows less */
  }
};

/**
 * @param {object} o
 * @param {object} o.lg   loadLeague() result
 * @param {number[]} o.days   the week's scoring periods, in order
 * @param {(id: number, sp: number) => number | null} o.pointsOn
 * @param {{get: (id: number, sp: number) => object[] | undefined}} o.book   roster book
 * @param {() => void} o.rerun
 */
export function createWinHistory({ lg, days, pointsOn, book, rerun }) {
  const base = `efbh-wp|v${VERSION}|${lg.api.leagueId}|${lg.api.season}`;
  const startOf = (sp) => dateOfPeriod(lg.day1, sp).getTime();
  const weekStart = startOf(days[0]);
  const weekEnd = startOf(days[days.length - 1] + 1);
  // Day points exist for "before day 0" (k = -1) and after each finished day.
  const finished = days.filter((sp) => sp < lg.currentSp);
  let busy = false;

  const pairKey = (ids) => [...ids].sort((a, b) => a - b).join('-');

  /** Replay the week from the end of day k (k = -1: before it starts). */
  async function replay(ids, k) {
    const after = days.slice(k + 1);
    const upTo = days.slice(0, k + 1);
    const healthyBy = days.slice(0, Math.max(k, 0) + 1); // played by then => healthy then
    const rosters = ids.map((id) => days.map((sp) => book.get(id, sp)));
    if (rosters.flat().some((r) => !r)) return null; // rosters still loading
    const playedBy = new Set();
    ids.forEach((_, i) =>
      days.forEach((sp, d) => {
        for (const p of rosters[i][d]) if (healthyBy.some((s) => p.played?.[s] > 0)) playedBy.add(p.id);
      }),
    );
    const asOf = (players) => players.map((p) => (playedBy.has(p.id) ? { ...p, injuryStatus: 'ACTIVE' } : p));
    const actual = ids.map((id) => upTo.reduce((n, sp) => n + (pointsOn(id, sp) ?? 0), 0));
    if (!after.length) {
      // Week over: the result is known.
      const [a, b] = actual;
      return { [ids[0]]: a > b ? 1 : a < b ? 0 : 0.5, [ids[1]]: b > a ? 1 : b < a ? 0 : 0.5 };
    }
    const ctx = { proSchedule: lg.proSchedule, slotIds: lg.slotIds, currentSp: -1 };
    const teams = ids.map((id, i) =>
      teamInput(
        id,
        ids[1 - i],
        actual[i],
        after.map((sp) => ({ sp, players: asOf(rosters[i][days.indexOf(sp)]) })),
        ctx,
      ),
    );
    const r = await runSimulation({ ...SIM_PARAMS, runs: REPLAY_RUNS, teams, cut: 0, seed: 1000 + k });
    return { [ids[0]]: r.win[ids[0]], [ids[1]]: r.win[ids[1]] };
  }

  /** Fill in the next missing day point, one simulation at a time. */
  function backfill(ids, store, key) {
    if (busy) return;
    const ks = [-1, ...finished.map((sp) => days.indexOf(sp))];
    const k = ks.find((x) => !store.days[x]);
    if (k === undefined) return;
    busy = true;
    replay(ids, k)
      .then((w) => {
        if (!w) return;
        store.days[k] = w;
        save(key, store);
      })
      .catch((e) => console.warn('[efbh] win history replay failed', e))
      .finally(() => {
        busy = false;
        rerun();
      });
  }

  return {
    weekStart,
    weekEnd,
    /** Day starts, for the chart's day columns. */
    dayStarts: days.map((sp) => ({ sp, t: startOf(sp) })),

    /**
     * Points for the pair on screen, oldest first: {t, w: {id: chance}, kind: 'day'|'live'}.
     * Pass the latest live result (or null) to record it.
     */
    points(ids, liveResult) {
      if (ids.length !== 2) return [];
      const key = `${base}|${pairKey(ids)}`;
      const store = load(key) || { days: {}, live: [] };
      store.days ||= {};
      store.live ||= [];

      if (liveResult && lg.currentSp >= days[0] && lg.currentSp <= days[days.length - 1]) {
        const last = store.live[store.live.length - 1];
        const w = { [ids[0]]: liveResult.win[ids[0]], [ids[1]]: liveResult.win[ids[1]] };
        const now = Date.now();
        if (!last || (now - last.t >= LIVE_MIN_GAP_MS && last.w[ids[0]] !== w[ids[0]])) {
          store.live.push({ t: now, w });
          if (store.live.length > LIVE_MAX_POINTS) store.live.splice(0, store.live.length - LIVE_MAX_POINTS);
          save(key, store);
        }
      }
      backfill(ids, store, key);

      const out = [];
      for (const [k, w] of Object.entries(store.days)) {
        const ki = Number(k);
        out.push({ t: ki < 0 ? weekStart : startOf(days[ki] + 1), w, kind: 'day', k: ki });
      }
      // Live points only for days not covered by a replayed end-of-day point.
      const lastDayEnd = Math.max(weekStart, ...out.map((p) => p.t));
      for (const p of store.live) if (p.t > lastDayEnd) out.push({ ...p, kind: 'live' });
      return out.sort((a, b) => a.t - b.t);
    },
  };
}
