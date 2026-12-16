// Player card popup, on every league page: L5 AVG and games this week for whichever
// player is open (rostered or free agent), and his NBA team's depth chart with who owns
// each player in this league. Data is fetched per player on first open.
import { scoringPeriodsFor, lastNGamesAverage, teamName } from '../league.js';
import { projectPlayer } from '../model.js';
import { openPlayerCardId, decoratePlayerCard, PLAYER_CARD_CSS } from '../inject/playerCard.js';
import { decorateDepthChart, DEPTH_CHART_CSS } from '../inject/depthChart.js';
import { loadLeague } from './common.js';

export const css = PLAYER_CARD_CSS + DEPTH_CHART_CSS;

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

    const week = scoringPeriodsFor(lg.settings, lg.currentMatchup, {
      day1: lg.day1,
      finalScoringPeriod: lg.teamsJson.status?.finalScoringPeriod,
    });
    const byPeriod = lg.proSchedule.get(player?.proTeamId) || {};
    const games = week.filter((sp) => byPeriod[sp]);
    const left = games.filter((sp) => sp >= lg.currentSp).length;
    stats.push({
      label: 'GAMES WK',
      value: `${left} <span class="efbh-muted">/ ${games.length}</span>`,
      title: `${left} games left of ${games.length} this matchup week`,
    });
    return { stats, proTeamId: player?.proTeamId ?? null };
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
    decorateDepthChart(id, card ? (card.proTeamId != null ? depthFor(card.proTeamId) : 'error') : null);
  };
}
