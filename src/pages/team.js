// Team page: game counts in ESPN's lineup date carousel, GMS and L5 columns in the roster table.
import { scoringPeriodsFor, rosterPlayers, gamesInPeriods, periodOfDate, normName, teamName, gamesExplained } from '../league.js';
import { decorateDayCarousel, DAY_COUNTS_CSS } from '../inject/dayCounts.js';
import { decorateRosterColumns, ROSTER_COLUMNS_CSS } from '../inject/rosterColumns.js';
import { decorateLineupFlags, LINEUP_FLAGS_CSS } from '../inject/lineupFlags.js';
import { outOn } from '../model.js';
import { loadLeague, loadLast5, l5Cell, liveMatchupPoints, createRosterBook } from './common.js';

export const css = DAY_COUNTS_CSS + ROSTER_COLUMNS_CSS + LINEUP_FLAGS_CSS;

export const matches = (page) => page.path.startsWith('/basketball/team');

export const keyOf = (page) => `team|${page.leagueId}|${page.teamId}|${page.seasonId}|${page.scoringPeriodId}`;

/** @param {() => void} rerun  re-applies additions when lazily loaded data arrives */
export async function load(page, rerun) {
  const lg = await loadLeague(page);
  const team = lg.team(page.teamId);
  if (!team) throw new Error('team not found in league');

  // The roster as of the day being viewed, so pending adds/drops show on future days.
  const viewSp = page.scoringPeriodId ?? lg.currentSp;
  const rosterJson = await lg.api.rosterFor(team.id, viewSp, { past: viewSp < lg.currentSp });
  const weekPeriods = scoringPeriodsFor(lg.settings, lg.currentMatchup, {
    day1: lg.day1,
    finalScoringPeriod: lg.teamsJson.status?.finalScoringPeriod,
  });
  const players = gamesInPeriods(
    rosterPlayers((rosterJson.teams || []).find((t) => t.id === team.id)),
    lg.proSchedule,
    weekPeriods,
  );
  const byName = new Map(players.map((p) => [normName(p.name), p]));
  // "Left" counts from the day being viewed, or today if that's later.
  const fromSp = Math.max(lg.currentSp, viewSp);
  const last5 = await loadLast5(lg, players);
  const live = await liveMatchupPoints(lg, lg.currentMatchup, team.id, '/basketball/team').catch(() => null);
  const oppId = live?.teamIds.find((id) => id !== team.id);
  const weekSet = new Set(weekPeriods);
  // Each carousel day counts games from that day's own roster, so the numbers don't
  // change with the day being viewed. Start loading this week's days now.
  const book = createRosterBook(lg, rerun);
  for (const sp of weekPeriods) book.get(team.id, sp);

  console.info('[Fantasy Helper]', `${teamName(team)}: week ${weekPeriods[0]}-${weekPeriods.at(-1)}`);

  const countFor = (date) => {
    if (!lg.day1) return null;
    const sp = periodOfDate(lg.day1, date);
    if (sp < 1) return null;
    const games = book.gamesOn(team.id, sp);
    if (!games) return null;
    // This week's days that have started: the viewed team's points vs its opponent's.
    let score;
    if (live && oppId != null && weekSet.has(sp) && sp <= lg.currentSp) {
      score = { mine: live.pointsOn(team.id, sp) ?? 0, theirs: live.pointsOn(oppId, sp) ?? 0 };
    }
    return { games, title: gamesExplained(games), score };
  };

  const columns = [
    {
      key: 'gms',
      group: 'This week',
      label: 'GMS',
      title: 'Games left this week / games this week',
      cell: (name) => {
        const p = byName.get(normName(name));
        if (!p) return null;
        const left = p.gamePeriods.filter((sp) => sp >= fromSp).length;
        return `<span title="${left} games left of ${p.gamePeriods.length} this week"><b>${left}</b><span class="efbh-muted"> / ${p.gamePeriods.length}</span></span>`;
      },
      total: (names) => {
        const ps = names.map((n) => byName.get(normName(n))).filter(Boolean);
        if (!ps.length) return null;
        const left = ps.reduce((n, p) => n + p.gamePeriods.filter((sp) => sp >= fromSp).length, 0);
        const all = ps.reduce((n, p) => n + p.gamePeriods.length, 0);
        return `<span title="Games left / this week for the players above">${left}<span class="efbh-muted"> / ${all}</span></span>`;
      },
    },
    {
      key: 'l5',
      group: 'Recent',
      label: 'L5 AVG',
      title: 'Fantasy points per game, last 5 games played',
      cell: (name) => l5Cell(last5(name)),
    },
  ];

  // Lineup flags for the day being viewed, today or later (earlier days are settled).
  const flagFor = (name, slot) => {
    if (viewSp < lg.currentSp || slot === 'IR') return null;
    const p = byName.get(normName(name));
    if (!p) return null;
    const game = lg.proSchedule.get(p.proTeamId)?.[viewSp];
    const out = outOn(p, viewSp);
    if (slot === 'Bench') {
      return game && !out ? { kind: 'sit', label: 'has game', title: 'Has a game this day but is on the bench' } : null;
    }
    if (!game) return { kind: 'empty', label: 'no game', title: 'No game this day: this starting slot scores nothing' };
    if (out) return { kind: 'empty', label: 'out', title: `Listed ${p.injuryStatus.toLowerCase().replace(/_/g, ' ')}: this starting slot likely scores nothing` };
    return null;
  };

  return () => {
    decorateLineupFlags(flagFor);
    decorateDayCarousel(countFor);
    decorateRosterColumns(columns);
  };
}
