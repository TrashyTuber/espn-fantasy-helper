// Add Players page: the free-agent planner (spec, Feature 3). A slim "This week" line
// above ESPN's free-agent table (adds left, open slots per day, best 3 by Net) and
// GAMES / DROP / NET columns on ESPN's own table. Valued on recent form (streaming).
import { scoringPeriodsFor, dateOfPeriod, normName, toPlayer, teamName, BENCH_SLOT } from '../league.js';
import { planPickups, openSlots } from '../pickups.js';
import { decoratePickups, PICKUPS_CSS, signedPts } from '../inject/pickups.js';
import { decorateRosterColumns, ROSTER_COLUMNS_CSS } from '../inject/rosterColumns.js';
import { loadLeague } from './common.js';
import { recentForm, returnChance } from '../model.js';
import { returnSpOf } from '../injuries.js';
import { reportOk, reportProblem, reasonOf } from '../notice.js';

export const css = ROSTER_COLUMNS_CSS + PICKUPS_CSS;

export const matches = (page) => page.path.startsWith('/basketball/players/add');

export const keyOf = (page) => `fa|${page.leagueId}|${page.seasonId}`;

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/** Recompute this often (lock times pass, injuries change). */
const OUT = new Set(['OUT', 'INJURY_RESERVE', 'SUSPENSION']);
/** Listed out with no game this week on or after his expected return. */
const outAllWeek = (pk) => OUT.has(pk.player.injuryStatus) && !pk.games.some((sp) => returnChance(pk.player, sp) > 0);
const REFRESH_MS = 5 * 60 * 1000;
const POOL_SIZE = 250;
const LETTER = ['Su', 'M', 'Tu', 'W', 'Th', 'F', 'Sa'];
const WD = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

const shortName = (name) => {
  const parts = String(name).split(' ');
  return parts.length < 2 ? name : `${parts[0][0]}. ${parts.slice(1).join(' ')}`;
};

export async function load(page, rerun) {
  const lg = await loadLeague(page);
  const me = lg.team(page.teamId);
  if (!me) throw new Error('your team was not found in this league');
  const acq = lg.settings.settings?.acquisitionSettings || {};
  const limits = lg.settings.settings?.rosterSettings?.positionLimits || {};
  const counts = lg.settings.settings?.rosterSettings?.lineupSlotCounts || {};
  const rosterSpots = Object.entries(counts)
    .filter(([id]) => Number(id) !== 13)
    .reduce((n, [, c]) => n + c, 0);
  const proTeams = new Map(((await lg.api.schedule()).settings?.proTeams || []).map((t) => [t.id, t.abbrev]));
  const fin = lg.teamsJson.status?.finalScoringPeriod;
  const weekOf = (mp) => scoringPeriodsFor(lg.settings, mp, { day1: lg.day1, finalScoringPeriod: fin });
  const label = (sp) => {
    const d = dateOfPeriod(lg.day1, sp);
    return { wd: WD.format(d), md: `${d.getMonth() + 1}/${d.getDate()}`, letter: LETTER[d.getDay()] };
  };

  let view = { loading: true, status: 'Loading your roster&hellip;', days: [], best: [] };
  let byName = new Map();
  let computedAt = 0;
  let busy = false;

  async function compute() {
    const sp = lg.currentSp;
    const now = Date.now();
    // Roster locks at the day's first tip-off: after that, moves count from tomorrow.
    const firstTip = Math.min(...[...lg.proSchedule.values()].map((d) => d[sp] || Infinity));
    const locked = now >= firstTip;
    const tx = await lg.api.transactions(sp).catch(() => null);
    const addsToday = (tx?.transactions || []).filter(
      (t) => t.teamId === me.id && t.status === 'EXECUTED' && (t.items || []).some((i) => i.type === 'ADD'),
    ).length;
    const perDay = acq.matchupLimitPerScoringPeriod && acq.matchupAcquisitionLimit >= 0 ? acq.matchupAcquisitionLimit : null;
    const usedUp = perDay != null && addsToday >= perDay;
    const effSp = !locked && !usedUp ? sp : sp + 1;
    // Claims on players dropped in the last day wait out the waiver period first.
    const waiverSp = sp + Math.max(1, Math.ceil((acq.waiverHours ?? 24) / 24)) + 1;

    // The days the planner looks at: the rest of this week, or next week once it's over.
    let mp = lg.currentMatchup;
    let days = weekOf(mp).filter((d) => d >= sp);
    if (!days.some((d) => d >= effSp)) days = weekOf(++mp);

    const rosterOn = async (d) =>
      ((await lg.api.rosterFor(me.id, d)).teams || []).find((t) => t.id === me.id)?.roster?.entries || [];
    // Streaming is about who is hot now: every player (yours and the free agents) is
    // valued on recent form, so the drop and the pickup are compared the same way.
    const formPlayer = (raw, slotId, id) => ({ ...toPlayer(raw, slotId, id), proj: recentForm(raw) });
    const fromEntries = (es) => es.map((e) => formPlayer(e.playerPoolEntry?.player || {}, e.lineupSlotId, e.playerId));
    const today = fromEntries(await rosterOn(sp));
    const asOf = effSp === sp ? today : fromEntries(await rosterOn(effSp));
    const fa = await lg.api.freeAgents(sp, POOL_SIZE);
    const pool = (fa.players || [])
      .filter((e) => !e.onTeamId)
      .map((e) => ({ ...formPlayer(e.player || {}, BENCH_SLOT, e.id), waivers: e.status === 'WAIVERS' }));

    const ctx = { proSchedule: lg.proSchedule, slotIds: lg.slotIds, currentSp: sp, now };
    const t0 = performance.now();
    const plan = planPickups({
      roster: asOf,
      pool,
      days,
      effSp,
      waiverSp,
      ctx,
      rosterSpots,
      centerLimit: limits['5'] ?? -1,
    });
    console.info('[Fantasy Helper]', `pickups: ${pool.length} free agents in ${Math.round(performance.now() - t0)} ms`);

    const slots = openSlots(asOf, days, ctx).map((s) => (s.sp < effSp ? openSlots(today, [s.sp], ctx)[0] : s));
    const effLabel = effSp === sp ? 'today' : `from ${label(effSp).wd}`;
    const status =
      (perDay != null ? `Adds today <b>${Math.min(addsToday, perDay)}/${perDay}</b>` : 'Moves') +
      ` &middot; a pickup counts <b>${effLabel}</b>` +
      (plan.needDrop ? '' : ' &middot; open roster spot, no drop needed');

    const fmt = (pk) => {
      const x = pk.player;
      const dropName = pk.drop ? pk.drop.name : null;
      const startLabel = label(pk.start ?? effSp).wd;
      const tip =
        `${signedPts(pk.net)} expected points over the rest of the week, counting ${startLabel} on` +
        (dropName ? `, after dropping ${dropName}` : '') +
        `. ${pk.usable.length} of his ${pk.games.length} games would start.` +
        ` Form: ${x.proj.perGame.toFixed(1)} per game (${x.proj.basis})` +
        (pk.drop ? `; ${dropName} ${pk.drop.proj.perGame.toFixed(1)} (${pk.drop.proj.basis}).` : '.');
      return {
        net: signedPts(pk.net),
        tip,
        drop: dropName ? shortName(dropName) : 'None',
        dropTip: dropName
          ? `Drop ${dropName}: costs ${plan.drops.find((d) => d.player === pk.drop)?.cost.toFixed(1)} points over the rest of the week`
          : 'Open roster spot: no drop needed',
        sub: pk.overCenters
          ? `over ${limits['5']}-C limit`
          : OUT.has(x.injuryStatus) && !outAllWeek(pk)
            ? `out, back ${label(returnSpOf(x.id)).wd}?`
          : pk.waitBetter
            ? 'after tip-off'
            : x.waivers
              ? `claim, ${startLabel}`
              : '',
        games: pk.games.map((d) => ({ letter: label(d).letter, used: pk.usable.includes(d) })),
      };
    };
    const ranked = plan.picks.filter((p) => !p.overCenters && !outAllWeek(p));
    view = {
      loading: false,
      status,
      days: slots.map((s) => {
        const l = label(s.sp);
        return {
          letter: l.letter,
          open: s.open,
          counts: s.sp >= effSp,
          tip:
            `${l.wd} ${l.md}: ${s.open} of ${s.slots} starting slots open` +
            (s.sp >= effSp ? '' : ' (a pickup now is too late for this day)') +
            (s.sit ? `; ${s.sitNames.join(', ')} would sit` : ''),
        };
      }),
      best: ranked.slice(0, 3).map((p) => {
        const r = fmt(p);
        return { name: shortName(p.player.name), net: r.net, netValue: p.net, tip: r.tip };
      }),
      bestNote: ranked.length && ranked[0].net <= 0.05 ? 'no pickup beats your roster this week' : '',
    };
    byName = new Map(plan.picks.map((p) => [normName(p.player.name), { pick: p, row: fmt(p) }]));
    // Net sort order: by Net, then players over the center limit, then players who are out.
    const tier = (p) => (outAllWeek(p) ? 2 : p.overCenters ? 1 : 0);
    sortRows = [...plan.picks]
      .sort((a, b) => tier(a) - tier(b) || b.net - a.net)
      .map((p) => ({ id: p.player.id, slots: p.player.eligibleSlots, waivers: !!p.player.waivers }));
    if (sortOn) sendSort();
    console.info('[Fantasy Helper]', `${teamName(me)}: best pickup`, ranked[0]?.player.name, ranked[0]?.net);
  }

  const refresh = () => {
    if (busy || Date.now() - computedAt < REFRESH_MS) return;
    busy = true;
    computedAt = Date.now();
    compute()
      .then(() => reportOk('pickups'))
      .catch((err) => {
        reportProblem('pickups', `Pickup planner unavailable: ${reasonOf(err)}`, err);
        view = { loading: false, status: 'Planner unavailable right now', days: [], best: [] };
      })
      .finally(() => {
        busy = false;
        rerun();
      });
  };

  const pick = (name) => byName.get(normName(name));
  const isOut = (r) => outAllWeek(r.pick);
  const columns = [
    {
      key: 'fagames',
      group: 'This week',
      label: 'GAMES',
      title: 'His games left once a pickup counts: dark = would start for you, grey = would sit',
      cell: (name) => {
        const r = pick(name);
        if (!r) return null;
        if (!r.row.games.length) return '<span class="efbh-muted">none</span>';
        return r.row.games.map((g) => `<span class="efbh-fa-g${g.used ? ' efbh-fa-used' : ''}">${g.letter}</span>`).join('');
      },
    },
    {
      key: 'fadrop',
      group: 'This week',
      label: 'DROP',
      title: 'The player on your roster whose loss costs least for this pickup',
      cell: (name) => {
        const r = pick(name);
        if (!r) return null;
        if (isOut(r)) return '<span class="efbh-muted">--</span>';
        return `<span class="efbh-fa-drop" title="${esc(r.row.dropTip)}">${esc(r.row.drop)}</span>`;
      },
    },
    {
      key: 'fanet',
      group: 'This week',
      label: 'NET',
      title: 'Points added over the rest of the week after the drop, on recent form (last 7 days if 3+ games, else last 15)',
      cell: (name) => {
        const r = pick(name);
        if (!r) return null;
        if (isOut(r)) return `<span class="efbh-muted" title="Listed ${esc(r.pick.player.injuryStatus.toLowerCase().replace(/_/g, ' '))}: no games counted${returnSpOf(r.pick.player.id) ? ' (ESPN expects him back after this week)' : ''}">Out</span>`;
        if (r.pick.overCenters) return `<span class="efbh-muted" title="Adding him breaks the ${limits['5']}-center limit">C limit</span>`;
        return (
          `<span class="${r.pick.net > 0.05 ? 'efbh-fa-pos' : 'efbh-muted'}" title="${esc(r.row.tip)}">${r.row.net}</span>` +
          (r.row.sub ? `<span class="efbh-fa-sub">${esc(r.row.sub)}</span>` : '')
        );
      },
    },
  ];

  // Sort by Net: clicking NET re-orders ESPN's own table (all pages) by Net, through the
  // request hook in src/main/netSort.js. Clicking any of ESPN's headers hands back to ESPN.
  let sortOn = false;
  let sortRows = [];
  const sendSort = () =>
    document.dispatchEvent(new CustomEvent('efbh-netsort', { detail: JSON.stringify({ on: sortOn, rows: sortRows }) }));
  const setSort = (on) => {
    if (on === sortOn) return;
    sortOn = on;
    document.documentElement.classList.toggle('efbh-netsort-on', on);
    sendSort();
    rerun();
  };
  sortOff = () => setSort(false);
  const toggleSort = () => {
    if (!sortRows.length) return;
    setSort(!sortOn);
    reloadTable();
  };

  const netHeader = () => {
    const th = document.querySelector('.players-table table.Table--fixed-left thead tr:last-child th.efbh-col-fanet');
    const cell = th?.querySelector('.table--cell');
    if (!cell) return;
    if (!th.dataset.efbhSort) {
      th.dataset.efbhSort = '1';
      th.addEventListener('click', toggleSort);
    }
    const cls = `table--cell header efbh-sortable${sortOn ? ' efbh-sorted' : ''}`;
    if (cell.className !== cls) cell.className = cls;
    const html = `<span>NET</span>${sortOn ? SORT_ICON : ''}`;
    if (cell.innerHTML !== html) cell.innerHTML = html;
    cell.title = sortOn
      ? 'Sorted by Net (the 250 most-rostered free agents). Click to go back to ESPN\'s order'
      : 'Points added over the rest of the week after the drop, on recent form (last 7 days if 3+ games, else last 15). Click to sort by it';
  };

  refresh();
  return () => {
    refresh();
    if (sortOn && !document.querySelector('.freeagents__results')) setSort(false);
    decoratePickups({ ...view, sortNote: sortOn ? 'Sorted by Net, best first (the 250 most-rostered free agents)' : '' });
    decorateRosterColumns(columns);
    netHeader();
  };
}

/** ESPN's own caret for a sorted column. */
const SORT_ICON = '<svg class="sort--icon icon__svg" viewBox="0 0 24 24"><use xlink:href="#icon__caret__down"></use></svg>';

/** Turns the Net sort off; set by the live page instance. */
let sortOff = () => {};

// A click on any of ESPN's sortable headers means "sort ESPN's way": hand back before
// ESPN's own handler sends its request, so that request goes through unchanged.
document.addEventListener(
  'click',
  (e) => {
    const header = e.target.closest?.('.players-table thead .header.sortable');
    if (header && !header.closest('.efbh-col')) sortOff();
  },
  true,
);

/**
 * Make ESPN's table load again so the sort takes effect: go to page 1, or, already on
 * page 1 (ESPN ignores a click on the current page), to page 2 and back.
 */
async function reloadTable() {
  const pageButton = (label) =>
    [...document.querySelectorAll('.Pagination button, .Pagination a')].find((b) => b.textContent.trim() === label);
  const active = document.querySelector('.Pagination__list__item[class*="active"]')?.textContent.trim();
  if (active && active !== '1') {
    pageButton('1')?.click();
    return;
  }
  const two = pageButton('2');
  if (!two) return;
  const loaded = new Promise((resolve) => {
    const timer = setTimeout(resolve, 5000);
    document.addEventListener('efbh-netsort-loaded', () => (clearTimeout(timer), resolve()), { once: true });
  });
  two.click();
  await loaded;
  pageButton('1')?.click();
}
