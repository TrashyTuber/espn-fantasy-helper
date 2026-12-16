// Free-agent planner (spec, Feature 3): what each free agent would add to my team over
// the rest of the matchup week, net of the roster spot he takes.
//
// For a pickup X and a drop Y, each remaining day's expected points are worked out twice
// with the same lineup logic as everywhere else (dayGames: open slots, positions, play
// chances): with my roster, and with my roster minus Y plus X. The difference summed
// over the days the move would count is X's Net. So X only gains on days he plays and
// fits a slot that would otherwise be empty or weaker, and Y's lost games are charged.
// Pure functions: no DOM, no fetching.
import { dayGames } from './model.js';

const IR = 13;
const UNAVAILABLE = new Set(['OUT', 'INJURY_RESERVE', 'SUSPENSION']);
const CENTER = 5; // defaultPositionId
/** How many of the cheapest drops to try with each free agent. */
const DROP_CANDIDATES = 4;

/**
 * @param {object} o
 * @param {object[]} o.roster   my players (toPlayer shape), as of the first day the move counts
 * @param {object[]} o.pool     free agents (toPlayer shape, slotId bench), each with `waivers`
 * @param {number[]} o.days     remaining days of the week the planner looks at, in order
 * @param {number} o.effSp      first day an add made now would count
 * @param {number} o.waiverSp   first day a waiver claim would count
 * @param {object} o.ctx        {proSchedule, slotIds, currentSp, now}
 * @param {number} o.rosterSpots   non-IR roster spots (starters + bench)
 * @param {number} o.centerLimit   most centers allowed (by default position), -1 = none
 * @returns {{drops: object[], picks: object[]}}  picks sorted by net, best first
 */
export function planPickups({ roster, pool, days, effSp, waiverSp, ctx, rosterSpots, centerLimit }) {
  const exp = (players, sp) => dayGames(players, sp, ctx).expPts;
  const base = new Map(days.map((sp) => [sp, exp(roster, sp)]));
  const active = roster.filter((p) => p.slotId !== IR);
  const needDrop = active.length >= rosterSpots;
  const centers = roster.filter((p) => p.defaultPositionId === CENTER).length;
  const from = (sp0) => days.filter((sp) => sp >= sp0);

  // What each possible drop costs over the days a move counts.
  const drops = active
    .map((y) => {
      const without = roster.filter((p) => p !== y);
      const cost = from(effSp).reduce((n, sp) => n + (base.get(sp) - exp(without, sp)), 0);
      return { player: y, cost };
    })
    .sort((a, b) => a.cost - b.cost);
  const options = needDrop ? drops.slice(0, DROP_CANDIDATES).map((d) => d.player) : [null];

  const picks = [];
  for (const x of pool) {
    const start = x.waivers ? Math.max(effSp, waiverSp) : effSp;
    const counted = from(start);
    if (!counted.length) continue;
    let best = null;
    for (const y of options) {
      const after = [...roster.filter((p) => p !== y), x];
      const cLeft = centers - (y?.defaultPositionId === CENTER ? 1 : 0);
      const overCenters = centerLimit >= 0 && x.defaultPositionId === CENTER && cLeft >= centerLimit;
      const perDay = counted.map((sp) => {
        const g = dayGames(after, sp, ctx);
        const gameAt = ctx.proSchedule.get(x.proTeamId)?.[sp];
        const started = sp === ctx.currentSp && gameAt && gameAt <= ctx.now;
        const plays = !!gameAt && !started && !UNAVAILABLE.has(x.injuryStatus);
        return { sp, delta: g.expPts - base.get(sp), game: !!gameAt, used: plays && !g.sitNames.includes(x.name) };
      });
      const net = perDay.reduce((n, d) => n + d.delta, 0);
      // Before today's lock with today counted: compare waiting until games start (the
      // drop still plays today, the add counts from tomorrow).
      const later = start === ctx.currentSp ? perDay.slice(1).reduce((n, d) => n + d.delta, 0) : null;
      const cand = { drop: y, net, perDay, overCenters, waitBetter: later != null && later > net + 0.5, later };
      const score = (c) => (c.overCenters ? -1e9 : 0) + Math.max(c.net, c.later ?? -Infinity);
      if (!best || score(cand) > score(best)) best = cand;
    }
    const net = best.waitBetter ? best.later : best.net;
    const days_ = best.waitBetter ? best.perDay.slice(1) : best.perDay;
    picks.push({
      player: x,
      drop: best.drop,
      net,
      overCenters: best.overCenters,
      waitBetter: best.waitBetter,
      start: best.waitBetter ? days_[0]?.sp : start,
      games: days_.filter((d) => d.game).map((d) => d.sp),
      usable: days_.filter((d) => d.used).map((d) => d.sp),
    });
  }
  picks.sort((a, b) => (a.overCenters - b.overCenters) || b.net - a.net);
  return { drops, picks, needDrop };
}

/** My lineup's open starting slots for each day (slots no healthy player with a game fills). */
export function openSlots(roster, days, ctx) {
  return days.map((sp) => {
    const g = dayGames(roster, sp, ctx);
    return { sp, open: Math.max(0, g.slots - g.counted), slots: g.slots, sit: g.sit, sitNames: g.sitNames, kind: g.kind };
  });
}
