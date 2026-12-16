// League scoreboard: a "Top-5 race" table ranking all teams by points this week (or
// one day), with the bonus line, gap to it, games left and record if results hold.
// Each team in ESPN's matchup cards also gets its weekly rank.
import { scoringPeriodsFor, rosterPlayers, dayGames, bonusWinners, rankByPoints, teamName, dateOfPeriod } from '../league.js';
import { decorateRace, RACE_CSS } from '../inject/raceTable.js';
import { loadLeague, periodPoints, todayRefreshMs } from './common.js';
import { teamInput, runSimulation, RUNS, SIM_PARAMS } from '../sim.js';
import { reportOk, reportProblem, reasonOf } from '../notice.js';

export const css = RACE_CSS;

export const matches = (page) => page.path.startsWith('/basketball/league/scoreboard');

export const keyOf = (page) => `scoreboard|${page.leagueId}|${page.matchupPeriodId}|${page.seasonId}`;

export async function load(page, rerun) {
  const lg = await loadLeague(page);
  const mp = page.matchupPeriodId ?? lg.currentMatchup;
  const days = scoringPeriodsFor(lg.settings, mp, {
    day1: lg.day1,
    finalScoringPeriod: lg.teamsJson.status?.finalScoringPeriod,
  });
  const points = await periodPoints(lg, mp, '/basketball/league/scoreboard', rerun);
  const teams = (lg.teamsJson.teams || []).filter((t) => points.opponentOf(t.id) != null);
  const cut = bonusWinners(lg.settings, teams.length);
  const isCurrent = mp === lg.currentMatchup;
  const started = days.some((sp) => sp <= lg.currentSp);

  // All teams' rosters per day, fetched lazily (one call per day for the whole league).
  const rosterDays = new Map(); // sp -> Map(teamId -> players) | null while loading | 'error'
  const fetchedAt = new Map(); // sp -> time of the last fetch (today's rosters refresh)
  const loadDay = (sp) => {
    fetchedAt.set(sp, Date.now());
    lg.api
      .rosters(sp, { past: sp < lg.currentSp, today: sp === lg.currentSp })
      .then((j) => {
        rosterDays.set(sp, new Map((j.teams || []).map((t) => [t.id, rosterPlayers(t)])));
        reportOk('rosters');
      })
      .catch((err) => {
        if (!(rosterDays.get(sp) instanceof Map)) rosterDays.set(sp, 'error');
        reportProblem('rosters', `Some rosters could not be loaded (${reasonOf(err)}); totals that need them are left out`, err);
      })
      .finally(rerun);
  };
  const rostersOn = (sp) => {
    const v = rosterDays.get(sp);
    if (v === undefined) {
      rosterDays.set(sp, null);
      loadDay(sp);
      return null;
    }
    // Today's rosters carry live minutes: refresh every minute, keeping the old copy meanwhile.
    if (sp === lg.currentSp && Date.now() - fetchedAt.get(sp) > todayRefreshMs()) loadDay(sp);
    return v instanceof Map ? v : null;
  };
  const gamesOn = (teamId, sp) => {
    const r = rostersOn(sp)?.get(teamId);
    return r ? dayGames(r, sp, { proSchedule: lg.proSchedule, slotIds: lg.slotIds, currentSp: lg.currentSp }) : null;
  };
  // Games left only matter in the current week: today and the days ahead.
  const daysLeft = isCurrent ? days.filter((sp) => sp >= lg.currentSp) : [];
  for (const sp of daysLeft) rostersOn(sp);

  let view = 'week'; // or a scoring period id

  // Simulation (current week only): reruns when scores change, at most once a minute.
  const sim = { result: null, key: null, running: false, at: 0 };
  const ctx = { proSchedule: lg.proSchedule, slotIds: lg.slotIds, currentSp: lg.currentSp };
  const maybeSimulate = () => {
    if (!daysLeft.length || sim.running) return;
    const rosters = daysLeft.map((sp) => rostersOn(sp));
    if (!rosters.every(Boolean)) return;
    const actual = (id) => ptsFor(id, days);
    const key = teams.map((t) => actual(t.id)).join(',');
    if (key === sim.key || (sim.result && Date.now() - sim.at < 60 * 1000)) return;
    const input = {
      teams: teams.map((t) =>
        teamInput(t.id, points.opponentOf(t.id), actual(t.id), daysLeft.map((sp, i) => ({ sp, players: rosters[i].get(t.id) || [] })), ctx),
      ),
      cut,
      ...SIM_PARAMS,
      seed: Date.now() & 0xffff,
    };
    sim.running = true;
    sim.key = key;
    runSimulation(input)
      .then((r) => {
        sim.result = r;
        sim.at = Date.now();
        reportOk('sim');
      })
      .catch((e) => reportProblem('sim', 'Top-5 and win odds could not be worked out', e))
      .finally(() => {
        sim.running = false;
        rerun();
      });
  };

  const ptsFor = (id, list) => list.reduce((n, sp) => n + (points.pointsOn(id, sp) ?? 0), 0);

  const build = (v) => {
    const list = v === 'week' ? days : [v];
    const rows = teams.map((t) => {
      const pts = ptsFor(t.id, list);
      const opp = points.opponentOf(t.id);
      let games = null;
      if (v === 'week') {
        if (daysLeft.length) {
          const g = daysLeft.map((sp) => gamesOn(t.id, sp));
          games = g.every(Boolean)
            ? { n: g.reduce((a, x) => a + x.left, 0), detail: g.map((x, i) => ({ sp: daysLeft[i], g: x })) }
            : undefined;
        }
      } else {
        const g = gamesOn(t.id, v);
        games = g ? { n: g.counted, detail: [{ sp: v, g }] } : undefined;
      }
      // Projected final: the simulation's average once it has run (it includes injuries
      // and rest days); before that, points now plus what the rest of the week should add.
      const simmed = v === 'week' && sim.result && daysLeft.length;
      const proj = simmed
        ? sim.result.mean[t.id]
        : v === 'week' && daysLeft.length && games
          ? pts + games.detail.reduce((n, x) => n + x.g.expPts, 0)
          : undefined;
      const odds = simmed ? { top: sim.result.top[t.id], win: sim.result.win[t.id] } : null;
      // Simulated final-score percentiles [5, 10, 25, 50, 75, 90, 95].
      const range = simmed ? sim.result.q[t.id] : null;
      return { id: t.id, name: teamName(t), logo: t.logo, record: t.record?.overall, pts, proj, odds, range, opp, oppPts: ptsFor(opp, list), games };
    });
    const ranked = rankByPoints(rows, v === 'week' ? cut : 0);
    // Projected gap to the projected cut-th place, once every team's projection is in.
    if (v === 'week' && cut && ranked.every((r) => r.proj != null)) {
      const line = [...ranked].sort((a, b) => b.proj - a.proj)[cut - 1].proj;
      const projOf = new Map(ranked.map((r) => [r.id, r.proj]));
      for (const r of ranked) {
        r.projGap = r.proj - line;
        r.oppProj = projOf.get(r.opp);
      }
    }
    return ranked;
  };

  // Season standings, in ESPN's seed order (falls back to win % then points for).
  const playoffTeams = lg.settings.settings?.scheduleSettings?.playoffTeamCount || 0;
  // First-round byes fill the bracket up to a power of two (6 teams: 2 byes).
  const byes = playoffTeams > 1 ? 2 ** Math.ceil(Math.log2(playoffTeams)) - playoffTeams : 0;
  const standings = () => ({
    playoffTeams,
    byes,
    rows: (lg.teamsJson.teams || [])
      .filter((t) => t.record?.overall)
      .map((t) => ({ id: t.id, name: teamName(t), logo: t.logo, seed: t.playoffSeed || 99, rec: t.record.overall }))
      .sort((a, b) => a.seed - b.seed || (b.rec.percentage || 0) - (a.rec.percentage || 0) || (b.rec.pointsFor || 0) - (a.rec.pointsFor || 0)),
  });

  const mine = lg.team(page.teamId)?.id ?? null;
  const dayLabel = (sp) => {
    const dt = dateOfPeriod(lg.day1, sp);
    return `${dt.toLocaleDateString(undefined, { weekday: 'short' })} ${dt.getMonth() + 1}/${dt.getDate()}`;
  };

  return () => {
    maybeSimulate();
    const weekRows = build('week');
    decorateRace({
      rows: view === 'week' ? weekRows : view === 'standings' ? [] : build(view),
      standings: view === 'standings' ? standings() : null,
      weekRows,
      mine,
      dayLabel,
      view,
      days,
      dayStarted: (sp) => sp <= lg.currentSp,
      cut,
      isCurrent,
      started,
      teamName: (id) => teamName(teams.find((t) => t.id === id)),
      gamesMode: view === 'week' ? (daysLeft.length ? 'left' : 'none') : 'day',
      showProj: view === 'week' && daysLeft.length > 0,
      showOdds: view === 'week' && daysLeft.length > 0 && cut > 0,
      runs: RUNS,
      setView: (v) => {
        view = v;
        if (typeof v === 'number') rostersOn(v);
        rerun();
      },
    });
  };
}
