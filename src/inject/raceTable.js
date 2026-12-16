// "Top-5 race" section on ESPN's league scoreboard, placed between the Matchups picker
// and the matchup cards and styled like ESPN's own tables. Also tags each team in the
// matchup cards with its rank this week.

import { ordinal, gamesExplained } from '../league.js';

/** Teams within this many points of the bonus line, either side, are highlighted. */
const NEAR_LINE = 50;
const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/** 0.957 -> "96%", with <1% / >99% at the ends so nothing reads as certain. */
const pct = (p) => (p < 0.005 ? '<1%' : p > 0.995 ? '>99%' : `${Math.round(p * 100)}%`);
const signed = (n) => (n > 0 ? `+${fmt(n)}` : n < 0 ? `−${fmt(-n)}` : '0');

/** A W / L / T table cell, coloured like ESPN's results. */
function wl(result, title) {
  const cls = result === 'W' ? 'efbh-pos' : result === 'L' ? 'efbh-neg' : 'efbh-zero';
  return `<td class="efbh-c-wl ${cls}" title="${esc(title)}">${result}</td>`;
}

function recordText(r) {
  if (!r) return '';
  return `${r.wins}-${r.losses}-${r.ties}`;
}

/**
 * @param {object} d
 * @param {object[]} d.rows       ranked rows for the current view (rankByPoints output)
 * @param {object[]} d.weekRows   ranked rows for the whole week (for the card badges)
 * @param {'week'|number} d.view
 * @param {number[]} d.days
 * @param {(sp: number) => string} d.dayLabel
 * @param {(sp: number) => boolean} d.dayStarted
 * @param {number} d.cut          bonus places (0 = no bonus)
 * @param {boolean} d.isCurrent   this is the week in progress
 * @param {boolean} d.started     the week has begun
 * @param {number|null} d.mine    the signed-in user's team id
 * @param {(id: number) => string} d.teamName
 * @param {'left'|'day'|'none'} d.gamesMode
 * @param {(v: 'week'|number) => void} d.setView
 */
export function decorateRace(d) {
  const anchor = document.querySelector('.league-scoreboard-page .scoreboard > .pb5');
  if (!anchor) return;
  let box = anchor.parentElement.querySelector(':scope > .efbh-race');
  if (!box) {
    box = document.createElement('section');
    box.className = 'efbh-race';
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-view]');
      if (!b || b.disabled) return;
      const v = b.dataset.view;
      box._efbhSetView?.(v === 'week' || v === 'standings' ? v : Number(v));
    });
    anchor.insertAdjacentElement('afterend', box);
  }
  // The click handler reads this, so it always reaches the latest page data.
  box._efbhSetView = d.setView;

  const html = renderRace(d);
  if (box.dataset.efbh !== html) {
    box.dataset.efbh = html;
    box.innerHTML = html;
  }
  decorateCards(d);
}

function renderRace(d) {
  if (d.view === 'standings') return renderStandings(d);
  const week = d.view === 'week';
  const cutLabel = d.cut ? `top ${d.cut}` : '';

  const strip =
    `<div class="efbh-race-views" role="tablist">` +
    `<button type="button" data-view="week" class="${week ? 'efbh-on' : ''}">Week</button>` +
    d.days
      .map((sp) => {
        const on = d.view === sp;
        const can = d.dayStarted(sp);
        return `<button type="button" data-view="${sp}" class="${on ? 'efbh-on' : ''}"${can ? '' : ' disabled title="Not played yet"'}>${d.dayLabel(sp)}</button>`;
      })
      .join('') +
    `<button type="button" data-view="standings">Standings</button>` +
    `</div>`;

  const title =
    `<div class="efbh-race-head"><div><h2 class="efbh-race-title">${week && d.cut ? `Top-${d.cut} ${d.isCurrent ? 'Race' : 'Results'}` : 'League Scores'}</h2>` +
    `<div class="efbh-race-sub">${
      week && d.cut
        ? d.isCurrent
          ? `The ${cutLabel} scores this week each earn a bonus win; teams tied at the line all get it.`
          : `The ${cutLabel} scores that week each earned a bonus win.`
        : week
          ? 'Every team ranked by points this week.'
          : `Every team ranked by points on ${d.dayLabel(d.view)}.`
    }</div></div>${strip}</div>`;

  if (week && !d.started) {
    return title + `<div class="efbh-race-empty">This week hasn't started yet.</div>`;
  }

  const showGap = week && d.cut > 0;
  const showRecord = week && d.isCurrent && d.cut > 0;
  const gamesHead =
    d.gamesMode === 'left'
      ? `<th title="Games still to be played this week that count: at most one per starting slot per day; players who are out are left out">Gms Left</th>`
      : d.gamesMode === 'day'
        ? `<th title="Games that counted that day (at most one per starting slot)">Gms</th>`
        : '';

  const head =
    `<thead><tr><th class="efbh-c-rk">Rk</th><th class="efbh-c-team">Team</th><th>Pts</th>${
      d.showProj
        ? `<th title="Projected final score. Once the simulation has run: the average of ${d.runs.toLocaleString()} simulated weeks (injuries and rest days included), with a bar for the range of outcomes; before that: season and last-15 averages, best lineup by position each day">Proj</th>`
        : ''
    }${gamesHead}` +
    `${showGap ? `<th title="Points above or below ${ordinal(d.cut)} place">Gap to ${ordinal(d.cut)}</th>` : ''}` +
    `${d.showOdds ? `<th title="Chance of finishing in the top ${d.cut} this week, from ${d.runs.toLocaleString()} simulated weeks">Top-${d.cut} %</th>` : ''}` +
    `<th class="efbh-c-vs">Head to Head</th>` +
    `${showGap ? `<th class="efbh-c-wl" title="Head-to-head result${d.isCurrent ? ' if the scores hold' : ''}">H2H</th><th class="efbh-c-wl" title="Top-${d.cut} bonus result${d.isCurrent ? ' if the scores hold' : ''}">Bonus</th>` : ''}` +
    `${showRecord ? `<th title="Season record now, and after this week if the scores hold">Record</th>` : ''}</tr></thead>`;

  const lastIn = showGap ? Math.max(-1, ...d.rows.map((r, i) => (r.inBonus ? i : -1))) : -1;
  const cols = (head.match(/<th/g) || []).length;
  // One shared scale for the range bars, with the projected cut line (the cut-th best median).
  const ranged = d.rows.filter((r) => r.range);
  let scale = null;
  if (ranged.length === d.rows.length && ranged.length) {
    const lo = Math.min(...ranged.map((r) => r.range[1]));
    const hi = Math.max(...ranged.map((r) => r.range[5]));
    const meds = ranged.map((r) => r.range[3]).sort((a, b) => b - a);
    scale = { lo, hi, line: d.cut && meds.length >= d.cut ? meds[d.cut - 1] : null, cut: d.cut };
  }
  const body = d.rows
    .map((r, i) => {
      const near = showGap && Math.abs(r.gap) <= NEAR_LINE;
      const cls = [r.id === d.mine ? 'efbh-mine' : '', near ? 'efbh-near' : '']
        .filter(Boolean)
        .join(' ');
      const tied = d.rows.filter((x) => x.pts === r.pts).length > 1;

      let gms = '';
      if (d.gamesMode !== 'none') {
        if (r.games === undefined) gms = `<td class="efbh-muted">&hellip;</td>`;
        else if (r.games === null) gms = `<td class="efbh-muted">--</td>`;
        else {
          const tip =
            d.gamesMode === 'left'
              ? r.games.detail
                  .map(({ sp, g }) => `${d.dayLabel(sp)}: ${g.left} game${g.left === 1 ? '' : 's'}, ~${Math.round(g.expPts)} pts${g.sit ? ` (would sit: ${g.sitNames.join(', ')})` : ''}${g.dtd.length ? ` (day-to-day: ${g.dtd.join(', ')})` : ''}${g.out.length ? ` (out: ${g.out.join(', ')})` : ''}`)
                  .join('\n')
              : gamesExplained(r.games.detail[0].g);
          const dtd = r.games.detail.some(({ g }) => g.dtd.length);
          gms = `<td title="${esc(tip)}">${r.games.n}${dtd ? '<sup class="efbh-dtd">&bull;</sup>' : ''}</td>`;
        }
      }

      const gap = showGap
        ? `<td${near ? ` title="Within ${NEAR_LINE} points of the bonus line"` : ''}><span class="efbh-gap ${r.gap > 0 ? 'efbh-pos' : r.gap < 0 ? 'efbh-neg' : 'efbh-zero'}">${r.gap === 0 ? (tied ? 'tied' : 'on line') : signed(r.gap)}</span>${
            r.projGap != null ? `<div class="efbh-sub" title="Projected gap to projected ${ordinal(d.cut)} place">proj ${r.projGap === 0 ? 'on line' : signed(Math.round(r.projGap))}</div>` : ''
          }</td>`
        : '';

      const top = d.showOdds
        ? r.odds
          ? `<td class="efbh-c-odds"><span class="efbh-odds ${r.odds.top >= 0.5 ? 'efbh-pos' : 'efbh-neg'}">${pct(r.odds.top)}</span></td>`
          : `<td class="efbh-muted">&hellip;</td>`
        : '';
      const margin = r.pts - r.oppPts;
      const vs =
        `<td class="efbh-c-vs"><span class="${margin > 0 ? 'efbh-pos' : margin < 0 ? 'efbh-neg' : 'efbh-zero'}">${signed(margin)}</span>` +
        ` <span class="efbh-muted">vs ${esc(d.teamName(r.opp))}</span>${
          r.oppProj != null
            ? `<div class="efbh-sub">proj ${signed(Math.round(r.proj - r.oppProj))}${
                r.odds ? ` &middot; <span title="Chance of winning the matchup, from ${d.runs.toLocaleString()} simulated weeks">${pct(r.odds.win)} to win</span>` : ''
              }</div>`
            : ''
        }</td>`;

      let holds = '';
      let record = '';
      if (showGap) {
        const h2h = margin > 0 ? 'W' : margin < 0 ? 'L' : 'T';
        const bonus = r.inBonus ? 'W' : 'L';
        holds =
          wl(h2h, `Head to head vs ${d.teamName(r.opp)}`) +
          wl(bonus, r.inBonus ? `In the ${cutLabel}${tied && r.gap === 0 ? ' (tied at the line, still wins)' : ''}` : `Outside the ${cutLabel}`);
        if (showRecord && r.record) {
          const w = r.record.wins + (h2h === 'W') + (bonus === 'W');
          const l = r.record.losses + (h2h === 'L') + (bonus === 'L');
          const t = r.record.ties + (h2h === 'T');
          record = `<td class="efbh-c-rec"><span class="efbh-muted">${recordText(r.record)} &rarr;</span> <b>${w}-${l}-${t}</b></td>`;
        }
      }

      return (
        `<tr class="${cls}"><td class="efbh-c-rk">${r.rank}${tied ? '<span class="efbh-muted">T</span>' : ''}</td>` +
        `<td class="efbh-c-team"><a href="/basketball/team?leagueId=${new URLSearchParams(location.search).get('leagueId')}&teamId=${r.id}">` +
        `${r.logo ? `<img class="efbh-logo" alt="" src="${esc(r.logo)}">` : '<span class="efbh-logo"></span>'}<span>${esc(r.name)}</span></a></td>` +
        `<td class="efbh-c-pts">${fmt(r.pts)}</td>${
          d.showProj
            ? r.proj == null
              ? `<td class="efbh-muted">&hellip;</td>`
              : `<td class="efbh-c-proj">${r.range && scale ? rangeBar(r.range, scale) : ''}<span>${Math.round(r.proj)}</span></td>`
            : ''
        }${gms}${gap}${top}${vs}${holds}${record}</tr>` +
        // The bonus line: a quiet labelled divider under the last team in the bonus places.
        (i === lastIn && i < d.rows.length - 1
          ? `<tr class="efbh-line"><td colspan="${cols}"><span>Bonus line &middot; top ${d.cut}${
              d.isCurrent ? ' earn the bonus win' : ' earned the bonus win'
            }</span></td></tr>`
          : '')
      );
    })
    .join('');

  return title + `<div class="efbh-race-scroll"><table class="efbh-race-table">${head}<tbody>${body}</tbody></table></div>`;
}

/** The view strip, shared by the race and the standings. */
function viewStrip(d) {
  return (
    `<div class="efbh-race-views" role="tablist">` +
    `<button type="button" data-view="week">Week</button>` +
    d.days
      .map((sp) => `<button type="button" data-view="${sp}"${d.dayStarted(sp) ? '' : ' disabled title="Not played yet"'}>${d.dayLabel(sp)}</button>`)
      .join('') +
    `<button type="button" data-view="standings" class="efbh-on">Standings</button></div>`
  );
}

/** Games between two records: half a game per win or loss of difference. */
const gamesBetween = (a, b) => (a.wins - b.wins + (b.losses - a.losses)) / 2;

/**
 * Season standings: record, points for and against, and games ahead of / behind the
 * playoff line and the bye line. d.standings: {rows, playoffTeams, byes}.
 */
function renderStandings(d) {
  const { rows, playoffTeams, byes } = d.standings;
  const lineCol = (n, label) => {
    if (!n || n >= rows.length) return null;
    return {
      head: `<th title="Games ahead of ${ordinal(n + 1)} place (inside the ${label} line) or behind ${ordinal(n)} place (outside it)">${label === 'playoff' ? 'Playoffs' : 'Bye'}</th>`,
      cell: (r, i) => {
        const g = i < n ? gamesBetween(r.rec, rows[n].rec) : -gamesBetween(rows[n - 1].rec, r.rec);
        const text = g === 0 ? 'tied' : g > 0 ? `+${fmt(g)}` : `−${fmt(-g)}`;
        return `<td><span class="efbh-gap ${g === 0 ? 'efbh-zero' : i < n ? 'efbh-pos' : 'efbh-neg'}">${text}</span></td>`;
      },
    };
  };
  const po = lineCol(playoffTeams, 'playoff');
  const bye = lineCol(byes, 'bye');
  const sub =
    `Season record, bonus wins included.` +
    (playoffTeams ? ` Top ${playoffTeams} make the playoffs${byes ? `; the top ${byes} get a first-round bye` : ''}.` : '');
  const title =
    `<div class="efbh-race-head"><div><h2 class="efbh-race-title">Standings</h2><div class="efbh-race-sub">${sub}</div></div>${viewStrip(d)}</div>`;
  const head =
    `<thead><tr><th class="efbh-c-rk">Rk</th><th class="efbh-c-team">Team</th><th>W-L-T</th><th>Pct</th>` +
    `<th title="Points for">PF</th><th title="Points against">PA</th>${po ? po.head : ''}${bye ? bye.head : ''}<th>Streak</th></tr></thead>`;
  const cols = (head.match(/<th/g) || []).length;
  const leagueId = new URLSearchParams(location.search).get('leagueId');
  const divider = (text) => `<tr class="efbh-line"><td colspan="${cols}"><span>${text}</span></td></tr>`;
  const body = rows
    .map((r, i) => {
      const rec = r.rec;
      const streak = rec.streakLength ? `${rec.streakType === 'WIN' ? 'W' : rec.streakType === 'LOSS' ? 'L' : 'T'}${rec.streakLength}` : '--';
      return (
        `<tr class="${r.id === d.mine ? 'efbh-mine' : ''}"><td class="efbh-c-rk">${i + 1}</td>` +
        `<td class="efbh-c-team"><a href="/basketball/team?leagueId=${leagueId}&teamId=${r.id}">` +
        `${r.logo ? `<img class="efbh-logo" alt="" src="${esc(r.logo)}">` : '<span class="efbh-logo"></span>'}<span>${esc(r.name)}</span></a></td>` +
        `<td class="efbh-c-pts">${recordText(rec)}</td><td>${rec.percentage != null ? rec.percentage.toFixed(3).replace(/^0/, '') : '--'}</td>` +
        `<td>${fmt(rec.pointsFor || 0)}</td><td class="efbh-muted">${fmt(rec.pointsAgainst || 0)}</td>` +
        `${po ? po.cell(r, i) : ''}${bye ? bye.cell(r, i) : ''}<td class="efbh-muted">${streak}</td></tr>` +
        (bye && i === byes - 1 ? divider(`Bye line &middot; top ${byes}`) : '') +
        (po && i === playoffTeams - 1 ? divider(`Playoff line &middot; top ${playoffTeams}`) : '')
      );
    })
    .join('');
  return title + `<div class="efbh-race-scroll"><table class="efbh-race-table">${head}<tbody>${body}</tbody></table></div>`;
}

/** "(7-1-0, 1st) · 2nd this wk" on each team in ESPN's matchup cards. */
function decorateCards(d) {
  if (!d.started) return;
  const byId = new Map(d.weekRows.map((r) => [r.id, r]));
  for (const item of document.querySelectorAll('.ScoreboardScoreCell__Item')) {
    const href = item.querySelector('a[href*="teamId="]')?.getAttribute('href') || '';
    const id = Number(/teamId=(\d+)/.exec(href)?.[1]);
    const r = byId.get(id);
    const host = item.querySelector('.ScoreboardScoreCell__RecordContainer');
    if (!r || !host) continue;
    let tag = host.querySelector(':scope > .efbh-wk-rank');
    if (!tag) {
      tag = document.createElement('span');
      host.appendChild(tag);
    }
    const text = ` · ${ordinal(r.rank)} this wk`;
    const cls = `efbh-wk-rank${d.cut && r.inBonus ? ' efbh-in' : ''}`;
    if (tag.textContent !== text) tag.textContent = text;
    if (tag.className !== cls) tag.className = cls;
    const title = d.cut ? (r.inBonus ? `In the top ${d.cut} this week` : `Outside the top ${d.cut} this week`) : '';
    if (tag.title !== title) tag.title = title;
  }
}

// Matches ESPN's scoreboard cards: white, 1px light border, 8px corners, quiet grey
// headers, no heavy rules. Rounded pill switcher like ESPN's Matchups dropdown.
/** Range of simulated finals: thin bar = 8 in 10 weeks, thick = middle half, tick = median. */
function rangeBar(q, sc) {
  const W = 84;
  const x = (v) => 2 + ((v - sc.lo) / Math.max(1, sc.hi - sc.lo)) * (W - 4);
  const [, p10, p25, p50, p75, p90] = q;
  const tip =
    `Simulated final score: median ${Math.round(p50)}; middle half ${Math.round(p25)}\u2013${Math.round(p75)}; ` +
    `8 in 10 weeks ${Math.round(p10)}\u2013${Math.round(p90)}` +
    (sc.line != null ? `\nDashed line: ${ordinal(sc.cut)}-best median (${Math.round(sc.line)})` : '');
  return (
    `<svg class="efbh-range" width="${W}" height="16" viewBox="0 0 ${W} 16"><title>${esc(tip)}</title>` +
    (sc.line != null ? `<line class="efbh-range-cut" x1="${x(sc.line)}" x2="${x(sc.line)}" y1="0" y2="16"/>` : '') +
    `<rect class="efbh-range-out" x="${x(p10)}" y="6" width="${Math.max(1, x(p90) - x(p10))}" height="4" rx="2"/>` +
    `<rect class="efbh-range-mid" x="${x(p25)}" y="4" width="${Math.max(1, x(p75) - x(p25))}" height="8" rx="2"/>` +
    `<line class="efbh-range-med" x1="${x(p50)}" x2="${x(p50)}" y1="2" y2="14"/></svg>`
  );
}

export const RACE_CSS = `
.efbh-race {
  margin: 0 0 24px; border: 1px solid #dcdddf; border-radius: 8px; background: #fff; overflow: hidden;
  font-variant-numeric: tabular-nums;
}
.efbh-race-head { display: flex; justify-content: space-between; align-items: center; gap: 16px; flex-wrap: wrap; padding: 16px 20px 14px; }
.efbh-race-title { font-size: 18px; font-weight: 700; line-height: 22px; color: #121213; margin: 0; }
.efbh-race-sub { font-size: 12px; color: #6c6d6f; margin-top: 3px; }
.efbh-race-views { display: flex; border: 1px solid #c9cacc; border-radius: 20px; overflow: hidden; }
.efbh-race-views button {
  all: unset; cursor: pointer; padding: 6px 12px; font-size: 13px; color: #2b2c2d;
  border-left: 1px solid #e1e2e4; white-space: nowrap; line-height: 18px;
}
.efbh-race-views button:first-child { border-left: 0; padding-left: 16px; }
.efbh-race-views button:last-child { padding-right: 16px; }
.efbh-race-views button:hover:not([disabled]):not(.efbh-on) { background: #f5f8fc; }
.efbh-race-views button.efbh-on { background: #06c; color: #fff; font-weight: 600; border-left-color: #06c; }
.efbh-race-views button[disabled] { color: #b5b6b8; cursor: default; }
.efbh-race-empty { padding: 0 20px 18px; font-size: 13px; color: #6c6d6f; }
.efbh-race-scroll { overflow-x: auto; }
.efbh-race-table { width: 100%; border-collapse: collapse; font-size: 14px; color: #121213; }
.efbh-race-table th {
  text-align: right; padding: 8px 12px; font-size: 11px; font-weight: 600; text-transform: uppercase;
  letter-spacing: .02em; color: #6c6d6f; border-top: 1px solid #e6e7e9; border-bottom: 1px solid #e6e7e9;
  background: #fff; white-space: nowrap;
}
.efbh-race-table td { text-align: right; padding: 0 12px; height: 44px; border-bottom: 1px solid #f0f1f2; white-space: nowrap; }
.efbh-race-table tr:last-child td { border-bottom: 0; }
.efbh-race-table th:first-child, .efbh-race-table td:first-child { padding-left: 20px; }
.efbh-race-table th:last-child, .efbh-race-table td:last-child { padding-right: 20px; }
.efbh-race-table .efbh-c-rk { text-align: left; width: 28px; color: #6c6d6f; font-size: 13px; }
.efbh-race-table .efbh-c-team, .efbh-race-table .efbh-c-vs { text-align: left; }
.efbh-race-table .efbh-c-team { width: 28%; }
.efbh-race-table .efbh-c-team a { display: inline-flex; align-items: center; gap: 10px; color: #121213; font-weight: 600; text-decoration: none; }
.efbh-race-table .efbh-c-team a:hover span { color: #06c; text-decoration: underline; }
.efbh-race-table .efbh-logo { width: 24px; height: 24px; border-radius: 50%; object-fit: cover; flex: none; background: #f0f1f2; }
.efbh-race-table .efbh-c-pts { font-weight: 700; }
.efbh-race-table .efbh-c-proj { color: #48494a; }
.efbh-race-table .efbh-c-proj span { display: inline-block; min-width: 2.6em; }
.efbh-race-table .efbh-range { vertical-align: middle; margin-right: 8px; }
.efbh-range-out { fill: #c6dbf3; }
.efbh-range-mid { fill: #1a6fd0; }
.efbh-range-med { stroke: #121213; stroke-width: 2; }
.efbh-range-cut { stroke: #8b8c8e; stroke-width: 1; stroke-dasharray: 2 2; }
.efbh-race-table .efbh-odds { font-weight: 600; }
.efbh-race-table .efbh-sub { font-size: 11px; line-height: 13px; color: #8b8c8e; font-weight: 400; }
.efbh-race-table td:has(.efbh-sub) { height: 50px; }
.efbh-race-table .efbh-c-wl { text-align: center; width: 48px; font-weight: 700; }
.efbh-race-table tr.efbh-near td { background: #fffaeb; }
.efbh-race-table tr.efbh-near td:first-child { box-shadow: inset 3px 0 0 #f2a20d; }
.efbh-race-table tr.efbh-mine td { background: #f3f7fc; }
.efbh-race-table tr.efbh-mine td:first-child { box-shadow: inset 3px 0 0 #06c; }
.efbh-race-table tr.efbh-line td { height: auto; padding: 0; border-bottom: 1px solid #e6e7e9; border-top: 1px solid #e6e7e9; background: #f8f9fa; }
.efbh-race-table tr.efbh-line span {
  display: block; padding: 3px 20px; font-size: 10px; font-weight: 600; letter-spacing: .04em;
  text-transform: uppercase; color: #6c6d6f; text-align: left;
}
.efbh-race-table .efbh-pos { color: #00875a; }
.efbh-race-table .efbh-neg { color: #d00; }
.efbh-race-table .efbh-zero { color: #6c6d6f; }
.efbh-race-table .efbh-c-vs .efbh-pos, .efbh-race-table .efbh-c-vs .efbh-neg, .efbh-race-table .efbh-gap { font-weight: 600; }
.efbh-race-table .efbh-muted { color: #6c6d6f; font-weight: 400; }
.efbh-race-table .efbh-c-rk .efbh-muted { font-size: 10px; margin-left: 1px; }
.efbh-race-table sup.efbh-dtd { color: #e08a00; font-size: 11px; margin-left: 1px; }
.efbh-race-table .efbh-c-rec b { font-weight: 700; }
.ScoreboardScoreCell__RecordContainer .efbh-wk-rank { color: #6c6d6f; }
.ScoreboardScoreCell__RecordContainer .efbh-wk-rank.efbh-in { color: #00875a; font-weight: 600; }
`;
