// All calls to ESPN live here. Nothing else in the extension builds URLs.
// Read-only: every call is a GET.

const READS = 'https://lm-api-reads.fantasy.espn.com/apis/v3/games/fba';
// ESPN's public sports API (depth charts). Open to any origin, so no cookies are sent.
const CORE = 'https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba';
// ESPN's public NBA injury report (return dates). Also open to any origin.
const SITE = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';

const TTL = {
  schedule: 12 * 60 * 60 * 1000,
  settings: 60 * 60 * 1000,
  teams: 5 * 60 * 1000,
  roster: 5 * 60 * 1000,
  live: 30 * 1000,
  logs: 30 * 60 * 1000,
  depth: 30 * 60 * 1000,
  players: 10 * 60 * 1000,
};

const cache = new Map(); // url -> { at, promise }
/** Waits before each retry of a request that failed on the network or with a 5xx. */
const RETRY_DELAYS = [1000, 4000];

export class ApiError extends Error {
  constructor(message, { url, status } = {}) {
    super(message);
    this.name = 'ApiError';
    this.url = url;
    this.status = status;
  }
}

async function getJson(url, { ttl = 0, headers = {}, cookies = true } = {}) {
  const key = url + JSON.stringify(headers);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttl) return hit.promise;

  const promise = (async () => {
    for (let attempt = 0; ; attempt++) {
      try {
        // Content-script fetches run with the page's origin, so the user's
        // ESPN cookies go along exactly as they do for ESPN's own requests.
        const res = await fetch(url, { credentials: cookies ? 'include' : 'omit', headers });
        if (!res.ok) throw new ApiError(`ESPN returned ${res.status}`, { url, status: res.status });
        return await res.json();
      } catch (err) {
        // Dropped connections ("Failed to fetch": waking from sleep, a network blip) and
        // ESPN server errors usually pass: try again before giving up.
        const transient = err instanceof TypeError || err?.status >= 500;
        if (!transient || attempt >= RETRY_DELAYS.length) throw err;
        await new Promise((r) => setTimeout(r, RETRY_DELAYS[attempt]));
      }
    }
  })();

  cache.set(key, { at: Date.now(), promise });
  promise.catch(() => cache.delete(key));
  return promise;
}

function viewQuery(views, extra = {}) {
  const p = new URLSearchParams();
  for (const v of views) p.append('view', v);
  for (const [k, v] of Object.entries(extra)) p.set(k, String(v));
  return p.toString();
}

export function createApi({ season, leagueId }) {
  const base = `${READS}/seasons/${season}`;
  const league = `${base}/segments/0/leagues/${leagueId}`;

  return {
    season,
    leagueId,

    /** NBA schedule: settings.proTeams[].proGamesByScoringPeriod */
    schedule: () => getJson(`${base}?${viewQuery(['proTeamSchedules_wl'])}`, { ttl: TTL.schedule }),

    /** League rules, roster slots, matchup period -> scoring periods */
    settings: () => getJson(`${league}?${viewQuery(['mSettings'])}`, { ttl: TTL.settings }),

    /** Teams, owners, records, current periods */
    teams: () => getJson(`${league}?${viewQuery(['mTeam', 'mStatus'])}`, { ttl: TTL.teams }),

    /** Every team's roster for a day (about 1.6 MB). Past days never change, so cache them for good. */
    rosters: (scoringPeriodId, { past = false, today = false } = {}) =>
      getJson(`${league}?${viewQuery(['mRoster'], scoringPeriodId ? { scoringPeriodId } : {})}`, {
        ttl: past ? Infinity : today ? TTL.live : TTL.roster,
      }),

    /**
     * One team's roster as of a scoring period (~150 KB). Past days never change,
     * so pass `past: true` to cache them for the whole session.
     */
    rosterFor: (teamId, scoringPeriodId, { past = false, today = false } = {}) =>
      getJson(`${league}?${viewQuery(['mRoster'], { rosterForTeamId: teamId, scoringPeriodId })}`, {
        ttl: past ? Infinity : today ? TTL.live : TTL.roster,
      }),

    /** All matchups with totals and points by scoring period */
    matchups: () => getJson(`${league}?${viewQuery(['mMatchupScore'])}`, { ttl: TTL.live }),

    /**
     * Per-day stat lines (statSplitTypeId 5) for the last `periods` scoring periods,
     * for the given players. Used for last-N-games averages.
     */
    gameLogs: (playerIds, scoringPeriodId, periods = 30) => {
      const filter = {
        players: {
          filterIds: { value: [...playerIds].sort((a, b) => a - b) },
          filterStatsForTopScoringPeriodIds: { value: periods, additionalValue: [`00${season}`] },
        },
      };
      return getJson(`${league}?${viewQuery(['kona_playercard'], { scoringPeriodId })}`, {
        ttl: TTL.logs,
        headers: { 'x-fantasy-filter': JSON.stringify(filter) },
      });
    },

    /**
     * Per-day stat lines for the `limit` most-owned players over the last `periods`
     * scoring periods (~7 MB for 200 x 60). Used to rate NBA defenses.
     */
    topDayLines: (scoringPeriodId, limit = 200, periods = 60) => {
      const filter = {
        players: {
          limit,
          sortPercOwned: { sortAsc: false, sortPriority: 1 },
          filterStatsForTopScoringPeriodIds: { value: periods, additionalValue: [`00${season}`] },
          filterStatsForSplitTypeIds: { value: [5] },
          filterStatsForSourceIds: { value: [0] },
        },
      };
      return getJson(`${league}?${viewQuery(['kona_playercard'], { scoringPeriodId })}`, {
        ttl: TTL.logs,
        headers: { 'x-fantasy-filter': JSON.stringify(filter) },
      });
    },

    /** League view of specific players: name, injury, pro team, season stats, and who owns them (onTeamId, 0 = free agent). */
    playersInfo: (playerIds) => {
      const filter = { players: { filterIds: { value: [...playerIds].sort((a, b) => a - b) } } };
      return getJson(`${league}?${viewQuery(['kona_player_info'])}`, {
        ttl: TTL.players,
        headers: { 'x-fantasy-filter': JSON.stringify(filter) },
      });
    },

    /** Free agents and players on waivers, most owned first (the pool the planner ranks). */
    freeAgents: (scoringPeriodId, limit = 250) => {
      const filter = {
        players: {
          filterStatus: { value: ['FREEAGENT', 'WAIVERS'] },
          sortPercOwned: { sortAsc: false, sortPriority: 1 },
          limit,
        },
      };
      return getJson(`${league}?${viewQuery(['kona_player_info'], { scoringPeriodId })}`, {
        ttl: TTL.players,
        headers: { 'x-fantasy-filter': JSON.stringify(filter) },
      });
    },

    /** The league's transactions processed for one day (adds, drops, lineup moves). */
    transactions: (scoringPeriodId) =>
      getJson(`${league}?${viewQuery(['mTransactions2'], { scoringPeriodId })}`, { ttl: TTL.roster }),

    /** An NBA team's depth chart (ESPN ids, same as fantasy player / pro team ids). */
    depthChart: (proTeamId) =>
      getJson(`${CORE}/seasons/${season}/teams/${proTeamId}/depthcharts`, { ttl: TTL.depth, cookies: false }),

    /** The NBA injury report: status, expected return date and note for every listed player. */
    injuries: () => getJson(`${SITE}/injuries`, { ttl: TTL.depth, cookies: false }),
  };
}
