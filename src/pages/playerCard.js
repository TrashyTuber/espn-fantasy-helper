// Player card popup, on every league page: L5 AVG and games this week for whichever
// player is open (rostered or free agent), each of his games this week (projection and
// final), and his NBA team's depth chart with who owns each player in this league.
// Data is fetched per player on first open.
import { scoringPeriodsFor, lastNGamesAverage, teamName, rosterPlayers, dateOfPeriod, BENCH_SLOT, IR_SLOT } from '../league.js';
import { projectPlayer, outOn } from '../model.js';
import { openPlayerCardId, decoratePlayerCard, PLAYER_CARD_CSS } from '../inject/playerCard.js';
import { decorateDepthChart, DEPTH_CHART_CSS } from '../inject/depthChart.js';
import { decorateWeekGames, WEEK_GAMES_CSS } from '../inject/weekGames.js';
import { loadLeague } from './common.js';
import { dayLines, rotation, teammatesFactor, loadOpponentFactors } from '../gameProj.js';

export const css = PLAYER_CARD_CSS + WEEK_GAMES_CSS + DEPTH_CHART_CSS;

/** A game counts as live from tip-off until this long after it (then final). */
const GAME_LENGTH_MS = 2.75 * 60 * 60 * 1000;
const DTD = new Set(['DAY_TO_DAY', 'QUESTIONABLE', 'DOUBTFUL']);

const weekDays = (lg) =>
  scoringPeriodsFor(lg.settings, lg.currentMatchup, {
    day1: lg.day1,
    finalScoringPeriod: lg.teamsJson.status?.finalScoringPeriod,
  });

/** NBA depth chart player ids for a team (ESPN's order, no repeats). */
async function depthIds(lg, proTeamId) {
  const dc = await lg.api.depthChart(proTeamId);
  const idOf = (ref) => Number(/athletes\/(\d+)/.exec(ref || '')?.[1]);
  const pos = Object.values((dc.items || [])[0]?.positions || {});
  return [...new Set(pos.flatMap((v) => (v.athletes || []).map((a) => idOf(a.athlete?.$ref)).filter(Boolean)))];
}

/**
 * His teammates with their day lines and injury status, for the missing-teammates
 * adjustment. Null if unavailable (the projection then skips that adjustment).
 */
async function loadMates(lg, proTeamId, id) {
  const ids = (await depthIds(lg, proTeamId)).filter((x) => x !== id);
  if (!ids.length) return null;
  const [logs, info] = await Promise.all([lg.api.gameLogs(ids, lg.currentSp, 20), lg.api.playersInfo(ids)]);
  const status = new Map((info.players || []).map((e) => [e.id ?? e.player?.id, e.player?.injuryStatus || 'ACTIVE']));
  return (logs.players || [])
    .map((e) => e.player)
    .filter(Boolean)
    .map((p) => ({ ...p, injuryStatus: status.get(p.id) || p.injuryStatus || 'ACTIVE' }));
}

const pct = (f) => {
  const n = Math.round((f - 1) * 100);
  return n === 0 ? '0%' : `${n > 0 ? '+' : '\u2212'}${Math.abs(n)}%`;
};

/**
 * One tile per NBA game the player has this matchup week: opponent, projection, the
 * final (or live) points, and, if he is on a fantasy team, whether he started that day.
 */
async function loadWeek(lg, id, logsPlayer) {
  const [info, schedule] = await Promise.all([lg.api.playersInfo([id]), lg.api.schedule()]);
  const entry = (info.players || []).find((e) => (e.id ?? e.player?.id) === id);
  const raw = entry?.player || logsPlayer || {};
  const proTeamId = raw.proTeamId ?? logsPlayer?.proTeamId;
  // Adjustments: each is skipped (factor 1) if its data can't be loaded.
  const soft = (p, what) =>
    p.catch((err) => {
      console.info(`[Fantasy Helper] ${what} unavailable, projection not adjusted for it:`, err);
      return null;
    });
  const [mates, oppFactors] = await Promise.all([
    soft(loadMates(lg, proTeamId, id), 'teammates'),
    soft(loadOpponentFactors(lg), 'opponent ratings'),
  ]);
  const rotationAt = new Map(); // ref day -> rotation
  const rot = (ref) => {
    if (!rotationAt.has(ref)) rotationAt.set(ref, rotation(mates || [], lg.api.season, ref));
    return rotationAt.get(ref);
  };
  const proTeams = schedule.settings?.proTeams || [];
  const abbrevOf = new Map(proTeams.map((t) => [t.id, t.abbrev]));
  const mineGames = proTeams.find((t) => t.id === proTeamId)?.proGamesByScoringPeriod || {};
  const proj = projectPlayer(raw);
  const status = raw.injuryStatus || 'ACTIVE';
  const ownerId = entry?.onTeamId || null;

  // Points per day this season (stat 42 = games played).
  const lines = dayLines(logsPlayer, lg.api.season);

  const days = weekDays(lg);
  const now = Date.now();
  const games = days
    .filter((sp) => mineGames[sp]?.length)
    .map((sp) => {
      const g = mineGames[sp][0];
      const home = g.homeProTeamId === proTeamId;
      const opp = abbrevOf.get(home ? g.awayProTeamId : g.homeProTeamId) || '?';
      const date = dateOfPeriod(lg.day1, sp);
      const line = lines.get(sp);
      const state = now < g.date ? 'upcoming' : now - g.date < GAME_LENGTH_MS && sp >= lg.currentSp ? 'live' : 'final';
      const played = (line?.stats?.['42'] || 0) > 0 || (line?.stats?.['40'] || 0) > 0;

      // Rotation teammates missing: for a finished game, those who didn't play; for one
      // to come (or on now), those listed out for that day.
      const oppId = home ? g.awayProTeamId : g.homeProTeamId;
      const out = [];
      if (mates) {
        const ref = state === 'final' ? sp : lg.currentSp;
        for (const [mid, m] of rot(ref)) {
          const gone = state === 'final' ? !((m.lines.get(sp)?.stats?.['42'] || 0) > 0) : outOn({ id: mid, injuryStatus: m.player.injuryStatus }, sp);
          if (gone) out.push(m);
        }
      }
      const fMates = mates ? teammatesFactor(out.reduce((a, m) => a + m.min, 0)) : 1;
      const fOpp = oppFactors?.get(oppId) ?? 1;
      const base = proj.perGame || 0;
      const why = [`${base.toFixed(1)} per game (${proj.basis})`];
      if (mates) {
        why.push(
          `${pct(fMates)} teammates: ` +
            (out.length
              ? `${out.map((m) => `${m.name} (${Math.round(m.min)} min)`).join(', ')} out`
              : 'full rotation available (his average includes games when teammates sat)'),
        );
      }
      if (oppFactors) why.push(`${pct(fOpp)} opponent: ${opp} allow ${fOpp >= 1 ? 'more' : 'fewer'} fantasy points than average`);
      return {
        sp,
        day: date.toLocaleDateString(undefined, { weekday: 'short' }),
        date: date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' }),
        home,
        opp,
        oppLogo: `https://a.espncdn.com/i/teamlogos/nba/500/${opp.toLowerCase()}.png`,
        state,
        proj: base ? base * fMates * fOpp : null,
        projWhy: why.join('\n'),
        // Out (and not expected back by then) for a game still to come or going on now.
        out: state !== 'final' && outOn({ id, injuryStatus: status }, sp) && !played,
        dtd: DTD.has(status),
        pts: line ? line.appliedTotal || 0 : null,
        played,
        slot: null,
      };
    });

  // On a fantasy team: his lineup slot each day already played (past days cached for good).
  if (ownerId) {
    await Promise.all(
      games
        .filter((g) => g.state !== 'upcoming')
        .map(async (g) => {
          try {
            const json = await lg.api.rosterFor(ownerId, g.sp, { past: g.sp < lg.currentSp, today: g.sp === lg.currentSp });
            const p = rosterPlayers((json.teams || []).find((t) => t.id === ownerId)).find((x) => x.id === id);
            g.slot = !p ? null : p.slotId === IR_SLOT ? 'ir' : p.slotId === BENCH_SLOT ? 'bench' : 'start';
          } catch {
            /* the tile just shows no slot */
          }
        }),
    );
  }

  const first = dateOfPeriod(lg.day1, days[0]);
  const last = dateOfPeriod(lg.day1, days[days.length - 1]);
  const md = (d) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return { range: days.length ? `${md(first)} – ${md(last)}` : '', games, owned: !!ownerId };
}

/** "J. Morant", "R. Nembhard Jr." */
function shortName(p) {
  const parts = String(p.fullName || '').split(' ');
  if (parts.length < 2) return p.fullName || '?';
  return `${parts[0][0]}. ${parts.slice(1).join(' ')}`.replace(/\s+/g, ' ');
}

/**
 * Depth chart for one NBA team: positions in ESPN's order, each with its players by
 * rank, joined with this league's view of them (owner, injury, season average).
 */
async function loadDepth(lg, proTeamId, myTeamId) {
  const dc = await lg.api.depthChart(proTeamId);
  const chart = (dc.items || [])[0];
  const order = ['pg', 'sg', 'sf', 'pf', 'c'];
  const idOf = (ref) => Number(/athletes\/(\d+)/.exec(ref || '')?.[1]);
  const positions = Object.entries(chart?.positions || {})
    .sort(([a], [b]) => order.indexOf(a) - order.indexOf(b))
    .map(([key, v]) => ({
      pos: v.position?.abbreviation || key.toUpperCase(),
      ids: [...(v.athletes || [])].sort((a, b) => a.rank - b.rank).map((a) => idOf(a.athlete?.$ref)).filter(Boolean),
    }));
  const ids = [...new Set(positions.flatMap((p) => p.ids))];
  const info = ids.length ? await lg.api.playersInfo(ids) : { players: [] };
  const byId = new Map((info.players || []).map((e) => [e.id ?? e.player?.id, e]));
  const teams = new Map((lg.teamsJson.teams || []).map((t) => [t.id, t]));
  const mine = lg.team(myTeamId)?.id ?? null;
  const toPlayer = (id) => {
    const e = byId.get(id);
    const p = e?.player || {};
    const owner = e?.onTeamId ? teams.get(e.onTeamId) : null;
    const proj = e ? projectPlayer(p) : null;
    return {
      id,
      name: p.fullName || `#${id}`,
      short: p.fullName ? shortName(p) : `#${id}`,
      injury: p.injuryStatus || 'ACTIVE',
      avg: proj?.season ?? null,
      owner: owner ? { abbrev: owner.abbrev || teamName(owner), name: teamName(owner), mine: owner.id === mine } : null,
    };
  };
  const schedule = await lg.api.schedule(); // cached; holds the NBA team names
  const pro = (schedule.settings?.proTeams || []).find((t) => t.id === proTeamId);
  return {
    team: pro ? `${pro.location} ${pro.name}` : '',
    positions: positions.map((p) => ({ pos: p.pos, players: p.ids.map(toPlayer) })),
  };
}

export const keyOf = (page) => `card|${page.leagueId}|${page.seasonId}`;

/** @param {() => void} rerun  call to re-apply additions once data arrives */
export function create(page, rerun) {
  let lgPromise = null;
  const info = new Map(); // playerId -> stats | null (loading)

  async function fetchInfo(id) {
    lgPromise ??= loadLeague(page);
    const lg = await lgPromise;
    const logs = await lg.api.gameLogs([id], lg.currentSp);
    const player = (logs.players || [])[0]?.player;
    const stats = [];

    const l5 = lastNGamesAverage(player, lg.currentSp, 5);
    stats.push({
      label: 'L5 AVG',
      value: l5 ? l5.avg.toFixed(1) + (l5.games < 5 ? ` <span class="efbh-muted">(${l5.games})</span>` : '') : '--',
      title: l5 ? `Average over last ${l5.games} game${l5.games === 1 ? '' : 's'} played` : 'No games in the last 30 days',
    });

    const week = weekDays(lg);
    const byPeriod = lg.proSchedule.get(player?.proTeamId) || {};
    const games = week.filter((sp) => byPeriod[sp]);
    const left = games.filter((sp) => sp >= lg.currentSp).length;
    stats.push({
      label: 'GAMES WK',
      value: `${left} <span class="efbh-muted">/ ${games.length}</span>`,
      title: `${left} games left of ${games.length} this matchup week`,
    });
    return { stats, proTeamId: player?.proTeamId ?? null, player };
  }

  const weeks = new Map(); // playerId -> week | null (loading) | 'error'
  function weekFor(id, card) {
    if (!card?.player) return card ? 'error' : null;
    if (!weeks.has(id)) {
      weeks.set(id, null);
      lgPromise
        .then((lg) => loadWeek(lg, id, card.player))
        .then((w) => weeks.set(id, w))
        .catch((err) => {
          console.warn('[Fantasy Helper] this week unavailable:', err);
          weeks.set(id, 'error');
        })
        .finally(rerun);
    }
    return weeks.get(id);
  }

  const depths = new Map(); // proTeamId -> depth | null (loading) | 'error'
  function depthFor(proTeamId) {
    if (proTeamId == null) return null;
    if (!depths.has(proTeamId)) {
      depths.set(proTeamId, null);
      (lgPromise ??= loadLeague(page))
        .then((lg) => loadDepth(lg, proTeamId, page.teamId))
        .then((d) => depths.set(proTeamId, d))
        .catch((err) => {
          console.warn('[Fantasy Helper] depth chart unavailable:', err);
          depths.set(proTeamId, 'error');
        })
        .finally(rerun);
    }
    return depths.get(proTeamId);
  }

  return function decorate() {
    const id = openPlayerCardId();
    if (id == null) {
      // Popup open but its headshot (our player id) not filled in yet: look again shortly.
      if (document.querySelector('.player-card-modal')) setTimeout(rerun, 400);
      return;
    }
    if (!info.has(id)) {
      info.set(id, null);
      fetchInfo(id)
        .then((r) => info.set(id, r))
        .catch((err) => {
          console.warn('[Fantasy Helper] player card data unavailable:', err);
          info.set(id, { stats: [{ label: 'L5 AVG', value: '--', title: 'Data unavailable' }] });
        })
        .finally(rerun);
    }
    decoratePlayerCard(id, info.get(id));
    const card = info.get(id);
    // This Week goes right after ESPN's Stats section, the depth chart after it.
    decorateWeekGames(id, weekFor(id, card));
    decorateDepthChart(id, card ? (card.proTeamId != null ? depthFor(card.proTeamId) : 'error') : null);
  };
}
