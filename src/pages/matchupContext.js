// Shared setup for pages that show one matchup (FantasyCast, box score). FantasyCast
// switches matchups without changing the URL, so the teams are read from the page on
// every pass rather than fixed at load.
import { normName, teamName } from '../league.js';
import { loadLeague, periodPoints, createRosterBook } from './common.js';

/** Match a team name shown on the page (possibly truncated) to a team: exact first, then prefix. */
export function teamByShownName(teams, shown) {
  const n = normName(shown);
  if (!n) return null;
  const full = (t) => normName(teamName(t));
  return (
    teams.find((t) => full(t) === n) ??
    teams.find((t) => full(t).startsWith(n) || n.startsWith(full(t))) ??
    null
  );
}

/**
 * @param {() => string[]} shownNames  team names as currently shown on the page, left to right
 */
export async function loadMatchupContext(page, rerun, pathPrefix, shownNames) {
  const lg = await loadLeague(page);
  const matchupPeriod = page.matchupPeriodId ?? lg.currentMatchup;
  const points = await periodPoints(lg, matchupPeriod, pathPrefix, rerun);
  const book = createRosterBook(lg, rerun);
  const allTeams = lg.teamsJson.teams || [];

  /** [leftId, rightId] for the matchup on screen right now, or [] if not readable yet. */
  const teamOrder = () => {
    const ids = shownNames().slice(0, 2).map((n) => teamByShownName(allTeams, n)?.id ?? null);
    return ids.length === 2 && ids.every((id) => id != null) ? ids : [];
  };

  /** Waits (up to 10s) for the page to show its two teams; falls back to URL/SWID team. */
  const shownPair = async () => {
    for (const until = Date.now() + 10000; Date.now() < until; ) {
      const ids = teamOrder();
      if (ids.length) return ids;
      await new Promise((r) => setTimeout(r, 500));
    }
    const mine = lg.team(page.teamId);
    const opp = mine && points.opponentOf(mine.id);
    return mine && opp != null ? [mine.id, opp] : [];
  };

  const nameOf = (id) => teamName(allTeams.find((t) => t.id === id));
  return { lg, matchupPeriod, points, book, teamOrder, shownPair, nameOf, allTeams };
}
