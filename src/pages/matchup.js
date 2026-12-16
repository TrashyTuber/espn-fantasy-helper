// Matchup (box score) page: ESPN's "View" dropdown becomes day tabs (as on FantasyCast);
// ESPN's daily points table gets clickable headers, corrected points, daily winners and
// game counts; L5 column in both teams' box score tables.
import { periodOfDate } from '../league.js';
import { decorateMatchupDays, dailyTableTeamNames, MATCHUP_DAYS_CSS } from '../inject/matchupDays.js';
import { decorateDayTabs, DAY_TABS_CSS } from '../inject/dayTabs.js';
import { decorateRosterColumns, ROSTER_COLUMNS_CSS } from '../inject/rosterColumns.js';
import { loadLast5, l5Cell, projectedOn } from './common.js';
import { loadMatchupContext, teamByShownName } from './matchupContext.js';

export const css = MATCHUP_DAYS_CSS + DAY_TABS_CSS + ROSTER_COLUMNS_CSS;

export const matches = (page) => page.path.startsWith('/basketball/boxscore');

export const keyOf = (page) => `matchup|${page.leagueId}|${page.teamId}|${page.matchupPeriodId}|${page.seasonId}`;

/** Team names in the page's order: the daily table's rows, else the header. */
const shownNames = () => {
  const rows = dailyTableTeamNames();
  return rows.length ? rows : [...document.querySelectorAll('.teamName')].map((e) => e.textContent.trim());
};

export async function load(page, rerun) {
  const ctx = await loadMatchupContext(page, rerun, '/basketball/boxscore', shownNames);
  const { lg, points, book, allTeams } = ctx;
  const pair = await ctx.shownPair();
  if (!pair.length) throw new Error('could not tell which matchup this is');

  // L5 for everyone on either roster today.
  const everyone = (
    await Promise.all(
      pair.map((id) =>
        lg.api
          .rosterFor(id, lg.currentSp)
          .then((j) => (j.teams || []).find((t) => t.id === id)?.roster?.entries || [])
          .catch(() => []),
      ),
    )
  )
    .flat()
    .map((e) => ({ id: e.playerId }));
  const last5 = await loadLast5(lg, everyone);

  const gamesOn = (id, sp) => book.gamesOn(id, sp);
  const table = {
    periodOf: (date) => periodOfDate(lg.day1, date),
    teamOf: (shown) => teamByShownName(allTeams, shown)?.id ?? null,
    gamesOn,
    pointsOn: points.pointsOn,
  };
  const tabs = {
    teamOrder: ctx.teamOrder,
    pointsOn: points.pointsOn,
    gamesOn,
    nameOf: ctx.nameOf,
    logoOf: (id) => ctx.allTeams.find((t) => t.id === id)?.logo,
    projOn: projectedOn(lg, points.pointsOn, gamesOn),
    weekOpen: (days) => days.some((sp) => sp >= lg.currentSp),
  };
  const columns = [
    { key: 'l5', group: 'Recent', label: 'L5 AVG', title: 'Fantasy points per game, last 5 games played', cell: (name) => l5Cell(last5(name)) },
  ];

  return () => {
    decorateDayTabs(tabs);
    decorateMatchupDays(table);
    decorateRosterColumns(columns);
  };
}
