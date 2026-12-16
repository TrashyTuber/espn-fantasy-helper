// FantasyCast: ESPN's "View" dropdown becomes a linescore with each day's points and
// counted games for both teams, for whichever matchup is on screen; under it, the
// simulation's result and a chart of the final margin; the header gets each team's
// chance to win; under that, the chance to win across the week so far.
import { decorateDayTabs, DAY_TABS_CSS } from '../inject/dayTabs.js';
import { decorateWinOdds, WIN_ODDS_CSS } from '../inject/winOdds.js';
import { decorateSimChart, SIM_CHART_CSS } from '../inject/simChart.js';
import { decorateWinLine, WIN_LINE_CSS } from '../inject/winLine.js';
import { createWinHistory } from './winHistory.js';
import { loadMatchupContext } from './matchupContext.js';
import { projectedOn } from './common.js';
import { scoringPeriodsFor } from '../league.js';
import { teamInput, runSimulation, RUNS, SIM_PARAMS } from '../sim.js';
import { reportOk, reportProblem } from '../notice.js';

export const css = DAY_TABS_CSS + WIN_ODDS_CSS + SIM_CHART_CSS + WIN_LINE_CSS;

export const matches = (page) => page.path.startsWith('/basketball/fantasycast');

export const keyOf = (page) => `fcast|${page.leagueId}|${page.matchupPeriodId}|${page.seasonId}`;

/** Team names in the FantasyCast header, left to right. */
const shownNames = () => [...document.querySelectorAll('.team-names .teamName')].map((e) => e.textContent.trim());

export async function load(page, rerun) {
  const ctx = await loadMatchupContext(page, rerun, '/basketball/fantasycast', shownNames);
  const { lg, points, book } = ctx;
  const gamesOn = (id, sp) => book.gamesOn(id, sp);
  const tabs = {
    teamOrder: ctx.teamOrder,
    pointsOn: points.pointsOn,
    gamesOn,
    nameOf: ctx.nameOf,
    logoOf: (id) => ctx.allTeams.find((t) => t.id === id)?.logo,
    weekProjOf: (id) => simFor(ctx.teamOrder())?.mean[id] ?? null,
    projOn: projectedOn(lg, points.pointsOn, gamesOn),
    weekOpen: (days) => days.some((sp) => sp >= lg.currentSp),
  };

  const days = scoringPeriodsFor(lg.settings, ctx.matchupPeriod, {
    day1: lg.day1,
    finalScoringPeriod: lg.teamsJson.status?.finalScoringPeriod,
  });
  const daysLeft = days.filter((sp) => sp >= lg.currentSp);
  const simCtx = { proSchedule: lg.proSchedule, slotIds: lg.slotIds, currentSp: lg.currentSp };

  // One simulation per matchup shown; reruns when its score changes, at most once a minute.
  const sims = new Map(); // "a|b" -> {result, key, running, at}
  const simFor = (ids) => {
    if (ids.length !== 2 || !daysLeft.length) return null;
    const pair = ids.join('|');
    let s = sims.get(pair);
    if (!s) sims.set(pair, (s = { result: null, key: null, running: false, at: 0 }));
    const rosters = ids.map((id) => daysLeft.map((sp) => book.get(id, sp)));
    if (!s.running && rosters.flat().every(Boolean)) {
      const actual = ids.map((id) => days.reduce((n, sp) => n + (points.pointsOn(id, sp) ?? 0), 0));
      const key = actual.join(',');
      if (key !== s.key && !(s.result && Date.now() - s.at < 60 * 1000)) {
        s.running = true;
        s.key = key;
        const teams = ids.map((id, i) =>
          teamInput(id, ids[1 - i], actual[i], daysLeft.map((sp, d) => ({ sp, players: rosters[i][d] })), simCtx),
        );
        runSimulation({ ...SIM_PARAMS, teams, cut: 0, seed: Date.now() & 0xffff })
          .then((r) => {
            s.result = r;
            s.at = Date.now();
            reportOk('sim');
          })
          .catch((e) => reportProblem('sim', 'Win odds could not be worked out', e))
          .finally(() => {
            s.running = false;
            rerun();
          });
      }
    }
    return s.result;
  };
  const mine = lg.team(page.teamId)?.id ?? null;
  const history = createWinHistory({ lg, days, pointsOn: points.pointsOn, book, rerun });

  return () => {
    const ids = ctx.teamOrder();
    const result = simFor(ids);
    decorateDayTabs(tabs);
    decorateSimChart({ result, ids, mine, nameOf: ctx.nameOf, runs: RUNS });
    decorateWinLine({
      ids,
      mine,
      nameOf: ctx.nameOf,
      points: history.points(ids, result),
      weekStart: history.weekStart,
      weekEnd: history.weekEnd,
      dayStarts: history.dayStarts,
    });
    decorateWinOdds(result ? ids.map((id) => result.win[id]) : null, RUNS);
  };
}
