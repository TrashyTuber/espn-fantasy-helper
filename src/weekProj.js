// Each team's expected points for the weeks ahead, for the season simulation (standings).
//
// From today's roster, day by day (NBA schedule, best lineup by position, injuries and
// return dates), with three corrections that keep everyday roster moves from swinging
// the whole season:
// - Open roster spots are filled with a replacement-level player (REPLACEMENT_PTS a game,
//   about 3.5 games a week) from tomorrow on: managers fill them, so a team between a
//   drop and an add, or mid-stream, isn't treated as short a player for months.
// - Day-to-day tags last a week (DTD_DAYS), not the rest of the season.
// - Weeks ahead are pulled toward the league average for that week (SHRINK): replayed on
//   weeks 5-8, a team's projected edge from its roster at the start of a week carried
//   about a third into the next week (slope 0.36) and barely beyond (about 0.1 two to
//   six weeks out); week-to-week scores themselves persisted only a little (r 0.28 one
//   week apart, 0.21 two). Rosters, form and injuries change too much for more.

import { dayGames } from './league.js';
import { returnSpOf } from './injuries.js';
import { LONG_OUT_DAYS, FUTURE_AVAIL } from './season.js';

const BENCH = 12;
const IR = 13;
const UNAVAILABLE = new Set(['OUT', 'INJURY_RESERVE', 'SUSPENSION']);
const DTD = new Set(['DAY_TO_DAY', 'QUESTIONABLE', 'DOUBTFUL']);

/** Day-to-day players count as healthy after this many days. */
export const DTD_DAYS = 7;
/** Points a game of the player who fills an open roster spot. */
export const REPLACEMENT_PTS = 22;
/** Share of a team's projected edge over the league average kept, by weeks ahead (1, 2, 3+). */
export const SHRINK = [0.35, 0.2, 0.2];

/** Pro team id of the stand-in, who plays every other day (about 3.5 games a week). */
const STAND_IN_TEAM = -1;

/** The NBA schedule plus the stand-in's. */
export function withStandIn(proSchedule) {
  const out = new Map(proSchedule);
  const days = {};
  let last = 0;
  for (const byDay of proSchedule.values()) for (const sp of Object.keys(byDay)) last = Math.max(last, Number(sp));
  for (let sp = 2; sp <= last; sp += 2) days[sp] = 1;
  out.set(STAND_IN_TEAM, days);
  return out;
}

/** Roster spots outside IR, from the league's slot counts. */
export function rosterSpots(settingsJson) {
  const counts = settingsJson?.settings?.rosterSettings?.lineupSlotCounts || {};
  return Object.entries(counts)
    .filter(([id]) => Number(id) !== IR)
    .reduce((n, [, c]) => n + c, 0);
}

/**
 * A player as he should count on day `sp`: IR players sit on the bench (the manager
 * activates them when healthy), a player out with no return date is back LONG_OUT_DAYS
 * from today, and a day-to-day tag runs out after DTD_DAYS.
 */
export function asOf(p, sp, currentSp) {
  let q = p;
  if (p.slotId === IR) q = { ...q, slotId: BENCH };
  if (UNAVAILABLE.has(p.injuryStatus) && returnSpOf(p.id) == null && sp >= currentSp + LONG_OUT_DAYS) q = { ...q, injuryStatus: 'ACTIVE' };
  if (DTD.has(p.injuryStatus) && sp >= currentSp + DTD_DAYS) q = { ...q, injuryStatus: 'ACTIVE' };
  return q;
}

/** Stand-ins for the roster spots a team has open (not counting IR). */
export function standIns(players, spots, slotIds) {
  const open = spots - players.filter((p) => p.slotId !== IR).length;
  const eligible = [...new Set([...slotIds, BENCH])];
  return Array.from({ length: Math.max(0, open) }, (_, k) => ({
    id: -1 - k,
    name: 'Open spot (replacement player)',
    proTeamId: STAND_IN_TEAM,
    slotId: BENCH,
    eligibleSlots: eligible,
    injuryStatus: 'ACTIVE',
    proj: { perGame: REPLACEMENT_PTS, avgMin: 30 },
  }));
}

/**
 * Expected points per team for each week, from today's rosters.
 * @param {object} o
 * @param {Map<number, object[]>} o.rosters   team id -> players (toPlayer)
 * @param {{week: number, days: number[]}[]} o.weeks   the current week first, then the rest
 * @param {object} o.ctx   {proSchedule, slotIds, currentSp}
 * @param {number} o.spots   roster spots outside IR
 * @returns {{week, raw: Record<number, number>, mean: Record<number, number>}[]}
 *   raw: the roster's own projection; mean: what the simulation uses (pulled toward the
 *   league average for weeks after the current one)
 */
export function projectWeeks({ rosters, weeks, ctx, spots }) {
  const proSchedule = withStandIn(ctx.proSchedule);
  const dayCtx = { ...ctx, proSchedule };
  const ids = [...rosters.keys()];
  const filled = new Map(ids.map((id) => [id, rosters.get(id).concat(standIns(rosters.get(id), spots, ctx.slotIds))]));
  return weeks.map(({ week, days }, i) => {
    const raw = {};
    for (const id of ids) {
      raw[id] = days
        .filter((sp) => sp >= ctx.currentSp)
        .reduce((n, sp) => {
          // Open spots get filled from tomorrow.
          const players = (sp > ctx.currentSp ? filled.get(id) : rosters.get(id)).map((p) => asOf(p, sp, ctx.currentSp));
          const exp = dayGames(players, sp, dayCtx).expPts;
          return n + (sp >= ctx.currentSp + 7 ? exp * FUTURE_AVAIL : exp);
        }, 0);
    }
    if (i === 0) return { week, raw, mean: { ...raw } };
    const k = SHRINK[Math.min(SHRINK.length, i) - 1];
    const avg = ids.reduce((n, id) => n + raw[id], 0) / Math.max(1, ids.length);
    const mean = Object.fromEntries(ids.map((id) => [id, avg + k * (raw[id] - avg)]));
    return { week, raw, mean };
  });
}
