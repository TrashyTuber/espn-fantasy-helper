import { createApi } from '../api.js';
import { startingSlotIds } from '../model.js';
import { guessSeason, readSwid, findMyTeam, indexProSchedule, openingDay, startingSlotCount, lastNGamesAverage, normName, rosterPlayers, dayGames, periodOfDate } from '../league.js';
import { refreshMs } from '../settings.js';
import { setReturns, indexReturns } from '../injuries.js';
import { reportOk, reportProblem, reasonOf } from '../notice.js';

/** League-wide data every page needs. All calls are cached in api.js. */
export async function loadLeague(page) {
  const season = page.seasonId ?? guessSeason();
  const api = createApi({ season, leagueId: page.leagueId });
  const [settings, teamsJson, schedule] = await Promise.all([api.settings(), api.teams(), api.schedule()]);
  const proSchedule = indexProSchedule(schedule);
  const day1 = openingDay(proSchedule);
  // Return dates for injured players; without them, out players just count as out.
  try {
    setReturns(indexReturns(await api.injuries(), (d) => periodOfDate(day1, d)));
    reportOk('injuries');
  } catch (err) {
    reportProblem('injuries', `Injury return dates unavailable (${reasonOf(err)}); players listed out count as out all week`, err);
  }
  return {
    api,
    settings,
    teamsJson,
    proSchedule,
    day1,
    slots: startingSlotCount(settings),
    slotIds: startingSlotIds(settings),
    currentSp: teamsJson.scoringPeriodId ?? teamsJson.status?.latestScoringPeriod,
    currentMatchup: teamsJson.status?.currentMatchupPeriod,
    team: (teamId) =>
      findMyTeam(teamsJson.teams || [], { teamId, swid: readSwid(document.cookie) }),
  };
}

/** name -> last-5-games average for a set of players (one request). */
export async function loadLast5(lg, players) {
  if (!players.length) return () => null;
  let logs;
  try {
    logs = await lg.api.gameLogs(players.map((p) => p.id), lg.currentSp);
    reportOk('l5');
  } catch (err) {
    reportProblem('l5', `Last-5 averages unavailable: ${reasonOf(err)}`, err);
    return () => null;
  }
  const byName = new Map();
  for (const pe of logs.players || []) {
    const r = lastNGamesAverage(pe.player, lg.currentSp, 5);
    if (r) byName.set(normName(pe.player.fullName), r);
  }
  return (name) => byName.get(normName(name)) ?? null;
}

/** Cell HTML for an L5 average; notes the game count when fewer than 5. */
export function l5Cell(r) {
  if (!r) return null;
  const tip = `Average over last ${r.games} game${r.games === 1 ? '' : 's'} played`;
  const few = r.games < 5 ? `<span class="efbh-muted"> (${r.games})</span>` : '';
  return `<span title="${tip}">${r.avg.toFixed(1)}${few}</span>`;
}

/**
 * Daily points for every matchup in a matchup period, from the API, refreshed every
 * minute while the page stays on `pathPrefix`.
 */
export async function periodPoints(lg, matchupPeriod, pathPrefix, onUpdate) {
  const index = (json) => {
    const byTeam = new Map(); // teamId -> { opp, pts }
    for (const m of json?.schedule || []) {
      if (m.matchupPeriodId !== matchupPeriod) continue;
      const sides = [m.home, m.away].filter(Boolean);
      for (const s of sides) {
        const opp = sides.find((o) => o !== s)?.teamId ?? null;
        byTeam.set(s.teamId, { opp, pts: s.pointsByScoringPeriod || {} });
      }
    }
    return byTeam;
  };
  let byTeam = index(await lg.api.matchups());
  // Every 30 s by default (as often as ESPN's own scoreboard), or as set on the options page.
  const poll = async () => {
    if (!location.pathname.startsWith(pathPrefix)) return;
    try {
      byTeam = index(await lg.api.matchups());
      reportOk('live');
      onUpdate?.(); // redraw (and let the simulation rerun) even if ESPN's page is quiet
    } catch (err) {
      reportProblem('live', 'Live scores could not be refreshed; showing the last ones loaded', err); // keep the last numbers
    }
    setTimeout(poll, refreshMs());
  };
  setTimeout(poll, refreshMs());
  return {
    opponentOf: (id) => byTeam.get(id)?.opp ?? null,
    pointsOn(id, sp) {
      const t = byTeam.get(id);
      const p = t?.pts[sp];
      if (p != null) return p;
      // A day with no entry yet scores 0 once it has started.
      return sp <= lg.currentSp && t ? 0 : null;
    },
  };
}

/** One team's matchup: its two team ids and daily points. Null if it has no matchup. */
export async function liveMatchupPoints(lg, matchupPeriod, teamId, pathPrefix) {
  const pts = await periodPoints(lg, matchupPeriod, pathPrefix);
  const opp = pts.opponentOf(teamId);
  if (opp == null) return null;
  return { teamIds: [teamId, opp], pointsOn: pts.pointsOn };
}

/**
 * Rosters by team and day, fetched on first use (past days cached for good).
 * `get` returns the players, or undefined while loading; `rerun` is called when one arrives.
 * Each day uses that day's own roster, so adds/drops count from the day they take effect.
 */
/** How often today's rosters (live minutes, who has played) are fetched again. */
export const todayRefreshMs = () => Math.max(60 * 1000, refreshMs());
/** How long before a roster that failed to load is fetched again. */
export const RETRY_FAILED_MS = 30 * 1000;

export function createRosterBook(lg, rerun) {
  const book = new Map(); // `${teamId}|${sp}` -> players | null (loading) | 'error'
  const fetchedAt = new Map(); // key -> time of the last fetch (today's rosters refresh)
  const load = (teamId, sp, key) => {
    fetchedAt.set(key, Date.now());
    lg.api
      .rosterFor(teamId, sp, { past: sp < lg.currentSp, today: sp === lg.currentSp })
      .then((json) => {
        book.set(key, rosterPlayers((json.teams || []).find((t) => t.id === teamId)));
        reportOk('rosters');
      })
      .catch((err) => {
        if (!book.get(key)) book.set(key, 'error');
        reportProblem('rosters', `Some rosters could not be loaded (${reasonOf(err)}); totals that need them are left out`, err);
      })
      .finally(rerun);
  };
  return {
    get(teamId, sp) {
      const key = `${teamId}|${sp}`;
      const v = book.get(key);
      if (v === undefined) {
        book.set(key, null);
        load(teamId, sp, key);
        return undefined;
      }
      // Today's roster carries live minutes and who has played: refresh it every minute,
      // keeping the old copy until the new one arrives.
      if (sp === lg.currentSp && Date.now() - fetchedAt.get(key) > todayRefreshMs()) load(teamId, sp, key);
      // A roster that failed to load is tried again after a while.
      else if (v === 'error' && Date.now() - fetchedAt.get(key) > RETRY_FAILED_MS) load(teamId, sp, key);
      return v === 'error' || v === null ? undefined : v;
    },
    /** Games the team gets credit for that day (see dayGames), or null while loading. */
    gamesOn(teamId, sp) {
      const players = this.get(teamId, sp);
      if (!players) return null;
      return dayGames(players, sp, { proSchedule: lg.proSchedule, slotIds: lg.slotIds, currentSp: lg.currentSp });
    },
  };
}

/**
 * Projected points for a team on a day: actual for past days; today, points so far plus
 * what's still expected; ahead, expected points from the best lineup. Null while loading.
 */
export function projectedOn(lg, pointsOn, gamesOn) {
  return (teamId, sp) => {
    if (sp < lg.currentSp) return pointsOn(teamId, sp);
    const g = gamesOn(teamId, sp);
    if (!g) return null;
    return (sp === lg.currentSp ? pointsOn(teamId, sp) ?? 0 : 0) + g.expPts;
  };
}
