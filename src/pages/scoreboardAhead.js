// League scoreboard for a week that hasn't started: every matchup projected from today's
// rosters (ahead.js), with injuries and each player's chance of missing games.
import { rosterPlayers, bonusWinners, teamName, dateOfPeriod } from '../league.js';
import { leagueRisks, aheadInput, simulateAhead, backOn, AHEAD_RUNS } from '../ahead.js';
import { missChance } from '../risk.js';
import { returnSpOf } from '../injuries.js';
import { runSimulation } from '../sim.js';
import { decorateAhead } from '../inject/aheadTable.js';
import { reportOk, reportProblem } from '../notice.js';

const IR = 13;
const UNAVAILABLE = new Set(['OUT', 'INJURY_RESERVE', 'SUSPENSION']);
const DTD = new Set(['DAY_TO_DAY', 'QUESTIONABLE', 'DOUBTFUL']);

export async function loadAhead(lg, page, mp, days, points, rerun) {
  const rostersJson = await lg.api.rosters(lg.currentSp, { today: true });
  const rosters = new Map((rostersJson.teams || []).map((t) => [t.id, rosterPlayers(t)]));
  const teams = (lg.teamsJson.teams || []).filter((t) => points.opponentOf(t.id) != null);
  const cut = bonusWinners(lg.settings, teams.length);
  const ctx = { proSchedule: lg.proSchedule, slotIds: lg.slotIds, currentSp: lg.currentSp };
  const risks = leagueRisks(rosters, lg.proSchedule, lg.currentSp);
  const date = (sp) => dateOfPeriod(lg.day1, sp);
  const short = (sp) => date(sp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  const mid = days[Math.floor(days.length / 2)];

  const input = aheadInput(
    teams.map((t) => ({ id: t.id, opp: points.opponentOf(t.id), players: rosters.get(t.id) || [] })),
    days,
    ctx,
    risks,
  );
  const sim = { result: null, error: null };
  runSimulation({ ...input, cut, seed: (lg.currentSp * 7919 + mp) >>> 0 }, simulateAhead)
    .then((r) => {
      sim.result = r;
      reportOk('ahead');
    })
    .catch((e) => {
      sim.error = e;
      reportProblem('ahead', 'Projections for this week could not be worked out', e);
    })
    .finally(rerun);

  /** Each player's week: NBA games, games expected to count, miss chance, absence. */
  const playerLines = (t) => {
    const players = rosters.get(t.id) || [];
    const ti = input.teams.find((x) => x.id === t.id);
    const counted = new Map(ti.playerIds.map((id, i) => [id, sim.result?.playerGames[t.id]?.[i] ?? null]));
    return players
      .map((p) => {
        const sched = lg.proSchedule.get(p.proTeamId) || {};
        const nba = days.filter((sp) => sched[sp]).length;
        const out = UNAVAILABLE.has(p.injuryStatus);
        const back = out ? backOn(p, lg.currentSp) : null;
        return {
          id: p.id,
          name: p.name,
          nba,
          counts: counted.get(p.id) ?? 0,
          miss: missChance(mid - lg.currentSp, risks.get(p.id) ?? 1),
          rr: risks.get(p.id) ?? 1,
          out,
          dtd: DTD.has(p.injuryStatus),
          ir: p.slotId === IR,
          // Expected back after the week starts: his absence touches this week.
          absent: out && back > days[0] ? { back, dated: returnSpOf(p.id) != null, text: short(back), during: back <= days[days.length - 1] } : null,
          mean: p.proj?.perGame || 0,
        };
      })
      .sort((a, b) => b.counts * b.mean - a.counts * a.mean);
  };

  const mine = lg.team(page.teamId)?.id ?? null;
  return () => {
    const r = sim.result;
    const rows = teams.map((t) => {
      const opp = points.opponentOf(t.id);
      return {
        id: t.id,
        name: teamName(t),
        abbrev: t.abbrev,
        logo: t.logo,
        record: t.record?.overall,
        opp,
        proj: r?.mean[t.id] ?? null,
        oppProj: r?.mean[opp] ?? null,
        range: r?.q[t.id] ?? null,
        win: r?.win[t.id] ?? null,
        top: r?.top[t.id] ?? null,
        games: r?.games[t.id] ?? null,
        players: playerLines(t),
      };
    });
    decorateAhead({
      rows,
      mine,
      cut,
      runs: AHEAD_RUNS,
      week: mp,
      range: `${short(days[0])} – ${short(days[days.length - 1])}`,
      weeksOut: Math.max(1, Math.ceil((days[0] - lg.currentSp) / 7)),
      teamName: (id) => teamName(teams.find((t) => t.id === id)),
      error: sim.error ? String(sim.error.message || sim.error) : null,
    });
  };
}
