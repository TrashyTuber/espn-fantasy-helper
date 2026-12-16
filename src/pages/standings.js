// League standings page: ESPN's League Standings table is replaced (in place) by ours,
// with records split into head-to-head and bonus wins and our own playoff odds.
import { scoringPeriodsFor, rosterPlayers, dayGames, bonusWinners, teamName } from '../league.js';
import { returnSpOf } from '../injuries.js';
import { simulateSeason, byeCount, LONG_OUT_DAYS, FUTURE_AVAIL, SEASON_RUNS } from '../season.js';
import { decorateStandings, STANDINGS_CSS } from '../inject/standings.js';
import { loadLeague } from './common.js';
import { reportOk, reportProblem, reasonOf } from '../notice.js';

export const css = STANDINGS_CSS;

export const matches = (page) => page.path.startsWith('/basketball/league/standings');

export const keyOf = (page) => `standings|${page.leagueId}|${page.seasonId}`;

const BENCH = 12;
const IR = 13;
const UNAVAILABLE = new Set(['OUT', 'INJURY_RESERVE', 'SUSPENSION']);

/**
 * A player as he should count on a day further ahead: IR players sit on the bench (the
 * manager activates them when healthy), and a player out with no expected return date is
 * taken to be back LONG_OUT_DAYS from today.
 */
function asOf(p, sp, currentSp) {
  let q = p;
  if (p.slotId === IR) q = { ...q, slotId: BENCH };
  if (UNAVAILABLE.has(p.injuryStatus) && returnSpOf(p.id) == null && sp >= currentSp + LONG_OUT_DAYS) {
    q = { ...q, injuryStatus: 'ACTIVE' };
  }
  return q;
}

export async function load(page) {
  const lg = await loadLeague(page);
  const sched = lg.settings.settings?.scheduleSettings || {};
  const lastWeek = sched.matchupPeriodCount;
  const playoffTeams = sched.playoffTeamCount || 0;
  const byes = byeCount(playoffTeams);
  const teams = lg.teamsJson.teams || [];
  const cut = bonusWinners(lg.settings, teams.length);
  const mine = lg.team(page.teamId)?.id ?? null;
  const current = lg.currentMatchup;
  const season = lg.api.season;

  const [matchups, rostersJson] = await Promise.all([lg.api.matchups(), lg.api.rosters(lg.currentSp, { today: true })]);
  const games = (matchups.schedule || []).filter((m) => m.matchupPeriodId <= lastWeek && m.home && m.away);

  // Results so far, from finished weeks.
  const finished = games.filter((m) => m.matchupPeriodId < current && m.winner !== 'UNDECIDED');
  const played = finished.map((m) => ({
    a: m.home.teamId,
    b: m.away.teamId,
    winner: m.winner === 'HOME' ? m.home.teamId : m.winner === 'AWAY' ? m.away.teamId : null,
  }));
  const h2h = new Map(teams.map((t) => [t.id, { w: 0, l: 0, t: 0 }]));
  for (const g of played) {
    for (const id of [g.a, g.b]) {
      const r = h2h.get(id);
      if (!r) continue;
      if (g.winner == null) r.t++;
      else if (g.winner === id) r.w++;
      else r.l++;
    }
  }

  // Projected points per team for each week left, from today's rosters.
  const roster = new Map((rostersJson.teams || []).map((t) => [t.id, rosterPlayers(t)]));
  const ctx = { proSchedule: lg.proSchedule, slotIds: lg.slotIds, currentSp: lg.currentSp };
  const finalSp = lg.teamsJson.status?.finalScoringPeriod;
  const weeks = [];
  for (let w = current; w <= lastWeek; w++) {
    const days = scoringPeriodsFor(lg.settings, w, { day1: lg.day1, finalScoringPeriod: finalSp });
    const ahead = days.filter((sp) => sp >= lg.currentSp);
    const pairs = games.filter((m) => m.matchupPeriodId === w).map((m) => [m.home.teamId, m.away.teamId]);
    const mean = {};
    for (const t of teams) {
      const players = roster.get(t.id) || [];
      mean[t.id] = ahead.reduce((n, sp) => {
        const exp = dayGames(players.map((p) => asOf(p, sp, lg.currentSp)), sp, ctx).expPts;
        return n + (sp >= lg.currentSp + 7 ? exp * FUTURE_AVAIL : exp);
      }, 0);
    }
    let actual;
    if (w === current && days.some((sp) => sp <= lg.currentSp)) {
      actual = {};
      for (const m of games.filter((x) => x.matchupPeriodId === w)) {
        for (const s of [m.home, m.away]) {
          actual[s.teamId] = days.reduce((n, sp) => n + (s.pointsByScoringPeriod?.[sp] ?? 0), 0);
        }
      }
    }
    weeks.push({ week: w, pairs, mean, actual, full: !actual });
  }
  const ahead = weeks.filter((w) => w.full);
  const perWeek = (id) => (ahead.length ? ahead.reduce((n, w) => n + w.mean[id], 0) / ahead.length : null);

  const record = Object.fromEntries(
    teams.map((t) => {
      const o = t.record?.overall || {};
      return [t.id, { wins: o.wins || 0, losses: o.losses || 0, ties: o.ties || 0, pf: o.pointsFor || 0 }];
    }),
  );

  let odds = null;
  let error = null;
  try {
    odds = simulateSeason({
      ids: teams.map((t) => t.id),
      record,
      played,
      weeks,
      cut,
      playoffTeams,
      byes,
      runs: SEASON_RUNS,
      seed: 20270,
    });
    reportOk('season');
  } catch (err) {
    error = reasonOf(err);
    reportProblem('season', 'Playoff odds could not be worked out', err);
  }

  const rows = teams
    .map((t) => {
      const o = t.record?.overall || {};
      const r = h2h.get(t.id);
      return {
        id: t.id,
        name: teamName(t),
        logo: t.logo,
        href: `/basketball/team?leagueId=${page.leagueId}&teamId=${t.id}&seasonId=${season}`,
        seed: t.playoffSeed || 0,
        wins: o.wins || 0,
        losses: o.losses || 0,
        ties: o.ties || 0,
        gb: o.gamesBack || 0,
        h2h: r,
        bonus: { w: (o.wins || 0) - r.w, l: (o.losses || 0) - r.l },
        pf: o.pointsFor || 0,
        perWeek: perWeek(t.id),
        odds: odds && {
          playoff: odds.playoff[t.id],
          bye: odds.bye[t.id],
          wins: odds.wins[t.id],
          losses: odds.losses[t.id],
          seedDist: odds.seedDist[t.id],
        },
      };
    })
    .sort((a, b) => (a.seed || 99) - (b.seed || 99));

  return () =>
    decorateStandings({
      rows,
      mine,
      playoffTeams,
      byes,
      cut,
      weeksLeft: weeks.length,
      runs: SEASON_RUNS,
      error,
    });
}
