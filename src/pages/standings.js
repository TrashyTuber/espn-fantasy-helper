// League standings page: ESPN's League Standings table is replaced (in place) by ours,
// with records split into head-to-head and bonus wins and our own playoff odds.
import { scoringPeriodsFor, rosterPlayers, bonusWinners, teamName } from '../league.js';
import { simulateSeason, byeCount, SEASON_RUNS } from '../season.js';
import { projectWeeks, rosterSpots } from '../weekProj.js';
import { decorateStandings, STANDINGS_CSS } from '../inject/standings.js';
import { loadLeague } from './common.js';
import { reportOk, reportProblem, reasonOf } from '../notice.js';

export const css = STANDINGS_CSS;

export const matches = (page) => page.path.startsWith('/basketball/league/standings');

export const keyOf = (page) => `standings|${page.leagueId}|${page.seasonId}`;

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

  // Projected points per team for each week left, from today's rosters (weekProj.js).
  const roster = new Map((rostersJson.teams || []).map((t) => [t.id, rosterPlayers(t)]));
  for (const t of teams) if (!roster.has(t.id)) roster.set(t.id, []);
  const ctx = { proSchedule: lg.proSchedule, slotIds: lg.slotIds, currentSp: lg.currentSp };
  const finalSp = lg.teamsJson.status?.finalScoringPeriod;
  const weekList = [];
  for (let w = current; w <= lastWeek; w++) {
    weekList.push({ week: w, days: scoringPeriodsFor(lg.settings, w, { day1: lg.day1, finalScoringPeriod: finalSp }) });
  }
  const projected = projectWeeks({ rosters: roster, weeks: weekList, ctx, spots: rosterSpots(lg.settings) });
  const weeks = weekList.map(({ week: w, days }, i) => {
    const pairs = games.filter((m) => m.matchupPeriodId === w).map((m) => [m.home.teamId, m.away.teamId]);
    let actual;
    if (w === current && days.some((sp) => sp <= lg.currentSp)) {
      actual = {};
      for (const m of games.filter((x) => x.matchupPeriodId === w)) {
        for (const s of [m.home, m.away]) {
          // Points so far, today's live points included (the projection adds what's left).
          actual[s.teamId] = days.reduce((n, sp) => n + (s.pointsByScoringPeriod?.[sp] ?? 0), 0);
        }
      }
    }
    return { week: w, pairs, mean: projected[i].mean, raw: projected[i].raw, actual, full: !actual };
  });
  const ahead = weeks.filter((w) => w.full);
  // Proj/Wk shows the roster's own projection; the odds use the shrunk one.
  const perWeek = (id) => (ahead.length ? ahead.reduce((n, w) => n + w.raw[id], 0) / ahead.length : null);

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
