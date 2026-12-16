// Projection, play-chance and lineup (slot-matching) logic, per the spec's "Core logic".
// Pure functions: no DOM, no fetching. The user's overrides (options page) come from settings.js.

import { overrideFor, B2B_PLAYS } from './settings.js';
import { returnSpOf } from './injuries.js';

const BENCH = 12;
const IR = 13;
const UNAVAILABLE = new Set(['OUT', 'INJURY_RESERVE', 'SUSPENSION']);
const DTD = new Set(['DAY_TO_DAY', 'QUESTIONABLE', 'DOUBTFUL']);

/** Minimum recent games before the last-15 average is trusted (fewer = back from injury). */
const MIN_RECENT_GP = 3;
/** A game this long after tip-off is treated as over. */
const GAME_LENGTH_MS = 2.75 * 60 * 60 * 1000;

/**
 * Per-game projection from a raw ESPN player's stats: the average of this season's and
 * the last-15 fantasy points per game. Players with fewer than 3 recent games (back from
 * injury) get the season average. No games yet this season: ESPN's own season projection,
 * then last season's average. Totals are divided by games played ourselves because ESPN's
 * appliedAverage is 0 on the last-15 split.
 * @returns {{perGame: number, season: number|null, recent: number|null, avgMin: number, basis: string}}
 */
export function projectPlayer(raw) {
  return withOverride(raw, baseProjection(raw));
}

/** Applies the user's override for this player: points per game, play chance, rests on back-to-backs. */
function withOverride(raw, proj) {
  const o = overrideFor(raw?.fullName);
  if (!o) return proj;
  const out = { ...proj };
  if (Number.isFinite(o.pts)) Object.assign(out, { perGame: o.pts, basis: 'your override', ptsOverride: true });
  if (Number.isFinite(o.chance)) out.chance = o.chance;
  if (o.b2b) out.restsB2b = true;
  return out;
}

function baseProjection(raw) {
  const stats = raw?.stats || [];
  const actual = stats.filter((s) => s.statSourceId === 0 && s.scoringPeriodId === 0);
  const season = Math.max(0, ...actual.map((s) => s.seasonId || 0));
  const split = (src, id, yr = season) =>
    stats.find((s) => s.statSourceId === src && s.statSplitTypeId === id && s.seasonId === yr && s.scoringPeriodId === 0);
  const perGame = (s) => {
    const gp = s?.stats?.['42'] || 0;
    return gp > 0 ? { pts: (s.appliedTotal || 0) / gp, min: (s.stats['40'] || 0) / gp, gp } : null;
  };

  const seas = perGame(split(0, 0));
  const recent = perGame(split(0, 2));
  if (seas) {
    const useRecent = recent && recent.gp >= MIN_RECENT_GP;
    return {
      perGame: useRecent ? (seas.pts + recent.pts) / 2 : seas.pts,
      season: seas.pts,
      recent: recent ? recent.pts : null,
      avgMin: seas.min || 30,
      basis: useRecent ? 'season + last 15' : 'season',
    };
  }
  const fallback = perGame(split(1, 0)) || perGame(split(0, 0, season - 1));
  return {
    perGame: fallback?.pts ?? 0,
    season: null,
    recent: null,
    avgMin: fallback?.min || 30,
    basis: fallback ? (split(1, 0) ? 'ESPN projection' : 'last season') : 'none',
  };
}

/** Fewest games in a recent window before its average counts as form. */
const FORM_WINDOWS = [
  { split: 1, minGp: 3, basis: 'last 7 days' },
  { split: 2, minGp: 2, basis: 'last 15 days' },
  { split: 3, minGp: 2, basis: 'last 30 days' },
];

/**
 * Recent-form projection, for streaming decisions: fantasy points per game over the last
 * 7 days if he played 3+ games in them, else the last 15 days (2+ games), else the last
 * 30; with none of those, the usual projection. Same shape as projectPlayer.
 */
export function recentForm(raw) {
  const base = projectPlayer(raw);
  if (base.ptsOverride) return base;
  const stats = raw?.stats || [];
  const season = Math.max(0, ...stats.filter((s) => s.statSourceId === 0 && s.scoringPeriodId === 0).map((s) => s.seasonId || 0));
  for (const w of FORM_WINDOWS) {
    const s = stats.find((x) => x.statSourceId === 0 && x.statSplitTypeId === w.split && x.seasonId === season && x.scoringPeriodId === 0);
    const gp = s?.stats?.['42'] || 0;
    if (gp >= w.minGp) {
      return { ...base, perGame: (s.appliedTotal || 0) / gp, avgMin: (s.stats['40'] || 0) / gp || base.avgMin, basis: w.basis, formGp: gp };
    }
  }
  return base;
}

/**
 * Chance a player plays a given game: healthy 0.97, day-to-day 0.75, out 0. The user's
 * override replaces the first two (an out player stays out); a player marked as resting
 * on back-to-backs plays the second night at B2B_PLAYS at most.
 */
export function playChance(status, proj, secondNight = false) {
  if (UNAVAILABLE.has(status)) return 0;
  const base = Number.isFinite(proj?.chance) ? proj.chance : DTD.has(status) ? 0.75 : 0.97;
  return secondNight && proj?.restsB2b ? Math.min(base, B2B_PLAYS) : base;
}

/** Play chance on the day ESPN expects an out player back, and on later days. */
export const RETURN_DAY_PLAYS = 0.45;
export const AFTER_RETURN_PLAYS = 0.75;

/**
 * For a player listed out: his chance to play on day `sp` from ESPN's expected return
 * date (0 before it, 0.45 on it, 0.75 after); 0 with no date. Not for other statuses.
 */
export function returnChance(p, sp) {
  const back = returnSpOf(p.id);
  if (back == null || sp < back) return 0;
  return sp === back ? RETURN_DAY_PLAYS : AFTER_RETURN_PLAYS;
}

/** Out on day `sp`: listed out (or IR / suspended) and not expected back by then. */
export const outOn = (p, sp) => UNAVAILABLE.has(p.injuryStatus) && returnChance(p, sp) === 0;

function defaultChance(status) {
  if (UNAVAILABLE.has(status)) return 0;
  if (DTD.has(status)) return 0.75;
  return 0.97;
}

/** The starting slot ids, one entry per slot (e.g. [0,1,2,3,4,5,6,11,11,11]). */
export function startingSlotIds(settingsJson) {
  const counts = settingsJson?.settings?.rosterSettings?.lineupSlotCounts || {};
  return Object.entries(counts)
    .filter(([id]) => Number(id) !== BENCH && Number(id) !== IR)
    .flatMap(([id, n]) => Array(n).fill(Number(id)));
}

/**
 * Puts players into starting slots by eligibility, best `weight` first: each player is
 * kept if the lineup can be rearranged to fit them (augmenting path), else they sit.
 * For this kind of problem that greedy order gives the best possible lineup.
 * @param {{eligibleSlots: number[], weight: number}[]} players
 * @param {number[]} slotIds   open slots, one entry per slot
 * @returns {{placed: object[], unplaced: object[]}}
 */
export function assignSlots(players, slotIds) {
  const order = [...players].sort((a, b) => b.weight - a.weight);
  const holder = new Array(slotIds.length).fill(-1); // slot index -> index into order
  const fits = order.map((p) => {
    const ok = new Set(p.eligibleSlots);
    return slotIds.map((s, i) => (ok.has(s) ? i : -1)).filter((i) => i >= 0);
  });
  const tryPlace = (pi, seen) => {
    for (const si of fits[pi]) {
      if (seen.has(si)) continue;
      seen.add(si);
      if (holder[si] === -1 || tryPlace(holder[si], seen)) {
        holder[si] = pi;
        return true;
      }
    }
    return false;
  };
  const placed = [];
  const unplaced = [];
  order.forEach((p, pi) => (tryPlace(pi, new Set()) ? placed : unplaced).push(p));
  return { placed, unplaced };
}

/** Normal-draw spread for one game: 31% of the projection, at least 9 points (per spec). */
export const gameSd = (mean) => Math.max(9, 0.31 * mean);

/**
 * Who can still score for one team on one day (today or ahead), before anyone plays:
 * - `open`: starting slots still free (today: minus slots locked by starters whose game began)
 * - `cands`: players whose game hasn't started, not out / IR, with projection, play chance
 *   and which open slots they fit (indices into `open`), best projection first
 * - `live`: locked starters in a game now, with the share of their game left (0..1)
 * - `lockedPlayed`: locked starters who are playing or played (they count as games)
 */
export function dayPool(players, sp, { proSchedule, slotIds, currentSp, now = Date.now() }) {
  const gameAt = (p) => proSchedule.get(p.proTeamId)?.[sp];
  const isStarter = (p) => p.slotId !== BENCH && p.slotId !== IR;
  const withGame = players.filter((p) => p.slotId !== IR && gameAt(p));
  const out = withGame.filter((p) => outOn(p, sp));
  let pool = withGame.filter((p) => !outOn(p, sp));
  let open = slotIds;
  const live = [];
  let lockedPlayed = 0;

  if (sp === currentSp) {
    const started = (p) => gameAt(p) <= now;
    open = [...slotIds];
    for (const p of withGame.filter((x) => isStarter(x) && started(x))) {
      const i = open.indexOf(p.slotId);
      if (i >= 0) open.splice(i, 1);
      const line = p.day?.[sp];
      const playing = line ? line.gp > 0 || line.min > 0 : !UNAVAILABLE.has(p.injuryStatus);
      if (!playing) continue;
      lockedPlayed++;
      if (now - gameAt(p) <= GAME_LENGTH_MS) {
        const rem = 1 - Math.min(1, (line?.min || 0) / (p.proj?.avgMin || 30));
        if (rem > 0) live.push({ id: p.id, name: p.name, mean: p.proj?.perGame || 0, rem });
      }
    }
    pool = pool.filter((p) => !started(p));
  }

  const cands = pool
    .map((p) => {
      const ok = new Set(p.eligibleSlots);
      const secondNight = !!proSchedule.get(p.proTeamId)?.[sp - 1];
      const chance = UNAVAILABLE.has(p.injuryStatus) ? returnChance(p, sp) : playChance(p.injuryStatus, p.proj, secondNight);
      return {
        id: p.id,
        name: p.name,
        status: p.injuryStatus,
        eligibleSlots: p.eligibleSlots,
        mean: p.proj?.perGame || 0,
        chance,
        // The user changed this player's chance: the simulation uses it as given.
        custom: chance !== defaultChance(p.injuryStatus),
        fits: open.map((sl, i) => (ok.has(sl) ? i : -1)).filter((i) => i >= 0),
      };
    })
    .sort((a, b) => b.mean * b.chance - a.mean * a.chance);
  return { open, cands, live, lockedPlayed, out: out.map((p) => p.name) };
}

/**
 * One team's day: games that count and expected points still to come.
 * - Past days: starters who actually played (that day's stat lines); nothing expected.
 * - Days ahead: players with a game who aren't out or on IR, put into the starting slots
 *   by position, best projection first (assumes the manager sets the best lineup).
 * - Today: starters whose game has started keep their slot; their live game adds the
 *   share of their projection for the minutes still to play. Everyone whose game hasn't
 *   started is matched into the slots that are left.
 * @returns {{counted, left, slots, sit, sitNames, dtd, out, kind, expPts}}
 *   counted: games credited that day; left: the part still to tip off; sit: healthy
 *   players with a game who don't fit; expPts: expected points not yet scored.
 */
export function dayGames(players, sp, ctx) {
  const slots = ctx.slotIds.length;
  if (sp < ctx.currentSp) {
    const counted = players.filter((p) => p.slotId !== BENCH && p.slotId !== IR && p.played?.[sp] > 0).length;
    return { counted, left: 0, slots, sit: 0, sitNames: [], dtd: [], out: [], kind: 'final', expPts: 0 };
  }
  const pool = dayPool(players, sp, ctx);
  const { placed, unplaced } = assignSlots(
    pool.cands.map((c) => ({ ...c, weight: c.mean * c.chance })),
    pool.open,
  );
  return {
    counted: pool.lockedPlayed + placed.length,
    left: placed.length,
    slots,
    sit: unplaced.length,
    sitNames: unplaced.map((p) => p.name),
    dtd: placed.filter((p) => DTD.has(p.status)).map((p) => p.name),
    out: pool.out,
    kind: sp === ctx.currentSp ? 'today' : 'ahead',
    expPts: pool.live.reduce((n, l) => n + l.mean * l.rem, 0) + placed.reduce((n, p) => n + p.weight, 0),
  };
}
