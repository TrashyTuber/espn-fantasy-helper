// Replaces ESPN's "View: [Dec 15 v]" dropdown on FantasyCast and the box score page
// with a linescore: one row per team (left team first, as on the page), one column per
// day plus Week and Proj. Each cell has the day's points and, under them, the games that
// count (at most one per starting slot). Days not played yet show projected points in
// grey italics. Clicking a column drives ESPN's own (hidden) dropdown, so ESPN still
// does the switching; the selected column is underlined in blue like ESPN's tabs.

import { parseCarouselDate } from './dayCounts.js';
import { gamesExplained } from '../league.js';

const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

function viewSelect() {
  for (const sel of document.querySelectorAll('.matchup-navigation select.dropdown__select')) {
    if ([...sel.options].some((o) => o.value === 'total')) return sel;
  }
  return null;
}

/** Change ESPN's React-controlled <select> the way a user would. */
export function chooseView(sel, value) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  setter.call(sel, String(value));
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Index of the larger of two values, -1 on a tie or if either is missing. */
const leader = (v) => (v[0] == null || v[1] == null || v[0] === v[1] ? -1 : v[0] > v[1] ? 0 : 1);

/**
 * @param {object} d
 * @param {() => number[]} d.teamOrder   [leftTeamId, rightTeamId] on screen now, or [] if unknown
 * @param {(teamId: number, sp: number) => number | null} d.pointsOn   null = day not started
 * @param {(teamId: number, sp: number) => object | null} d.gamesOn   dayGames() result, null while loading
 * @param {(teamId: number) => string} d.nameOf
 * @param {(teamId: number) => string} [d.logoOf]
 * @param {(teamId: number, sp: number) => number | null} [d.projOn]   actual or projected day points
 * @param {(days: number[]) => boolean} [d.weekOpen]   true while the week still has games to play
 * @param {(teamId: number) => number | null} [d.weekProjOf]   simulated projected final, if ready
 */
export function decorateDayTabs(d) {
  const sel = viewSelect();
  const nav = sel?.closest('.matchup-navigation');
  if (!nav) return;
  const ids = d.teamOrder();
  let box = nav.querySelector(':scope > .efbh-day-tabs');
  if (ids.length !== 2) {
    box?.remove(); // unknown matchup: show ESPN's dropdown rather than wrong numbers
    return;
  }

  if (!box) {
    box = document.createElement('div');
    box.className = 'efbh-day-tabs';
    box.addEventListener('click', (e) => {
      const cell = e.target.closest('[data-view]');
      const s = viewSelect();
      if (cell && s) chooseView(s, cell.dataset.view);
    });
    nav.appendChild(box);
  }

  const names = ids.map(d.nameOf);
  const opts = [...sel.options].filter((o) => o.value !== 'total');
  const days = opts.map((o) => Number(o.value));
  const totalOpt = [...sel.options].find((o) => o.value === 'total');
  const isSel = (v) => String(v) === sel.value;

  // Per day: header, and per team {pts, proj, games}.
  const cols = opts.map((o) => {
    const sp = Number(o.value);
    const date = parseCarouselDate(o.textContent.trim());
    const pts = ids.map((id) => d.pointsOn(id, sp));
    const proj = d.projOn ? ids.map((id) => d.projOn(id, sp)) : [null, null];
    const g = ids.map((id) => d.gamesOn(id, sp));
    return {
      view: o.value,
      day: date ? date.toLocaleDateString(undefined, { weekday: 'short' }) : o.textContent.trim(),
      date: date ? `${date.getMonth() + 1}/${date.getDate()}` : '',
      played: pts.every((p) => p != null),
      pts,
      proj,
      g: g.every(Boolean) ? g : null,
    };
  });

  const weekPts = ids.map((id) => {
    const v = days.map((sp) => d.pointsOn(id, sp)).filter((p) => p != null);
    return v.length ? v.reduce((a, b) => a + b, 0) : null;
  });
  const gamesKnown = cols.every((c) => c.g);
  const weekGames = ids.map((_, i) => (gamesKnown ? cols.reduce((n, c) => n + c.g[i].counted, 0) : null));
  const gamesLeft = ids.map((_, i) => (gamesKnown ? cols.reduce((n, c) => n + (c.g[i].kind === 'final' ? 0 : c.g[i].left), 0) : null));
  const open = !!d.weekOpen?.(days);
  const weekProj = ids.map((id) => {
    if (!open) return null;
    const sim = d.weekProjOf?.(id);
    if (sim != null) return sim;
    if (!d.projOn) return null;
    const v = days.map((sp) => d.projOn(id, sp));
    return v.every((p) => p != null) ? v.reduce((a, b) => a + b, 0) : null;
  });
  const showProj = weekProj.every((p) => p != null);

  const head =
    `<tr><th class="efbh-ls-team"></th>` +
    cols
      .map(
        (c) =>
          `<th data-view="${c.view}" class="efbh-ls-day${isSel(c.view) ? ' efbh-selected' : ''}" title="Show ${esc(c.day)} ${c.date}">` +
          `<span class="efbh-ls-wd">${esc(c.day)}</span><span class="efbh-ls-md">${c.date}</span></th>`,
      )
      .join('') +
    (totalOpt
      ? `<th data-view="total" class="efbh-ls-day efbh-ls-week${isSel('total') ? ' efbh-selected' : ''}" title="Show the whole week">` +
        `<span class="efbh-ls-wd">Week</span><span class="efbh-ls-md">Total</span></th>`
      : '') +
    (showProj
      ? `<th class="efbh-ls-proj" title="Projected final score${d.weekProjOf?.(ids[0]) != null ? ': average of the simulated weeks (injuries and rest days included)' : ''}">` +
        `<span class="efbh-ls-wd">Proj</span><span class="efbh-ls-md">Final</span></th>`
      : '') +
    `</tr>`;

  const gamesLine = (g, name) => {
    const extra =
      (g.sit ? `<sup class="efbh-sit">+${g.sit}</sup>` : '') + (g.dtd.length ? '<sup class="efbh-dtd">&bull;</sup>' : '');
    return `<span class="efbh-ls-g" title="${esc(gamesExplained(g, name))}">${g.counted} gm${g.counted === 1 ? '' : 's'}${extra}</span>`;
  };

  const row = (id, i) => {
    const logo = d.logoOf?.(id);
    let html =
      `<tr><th class="efbh-ls-team" scope="row">` +
      (logo ? `<img class="efbh-ls-logo" alt="" src="${esc(logo)}">` : '') +
      `<span>${esc(names[i])}</span></th>`;
    for (const c of cols) {
      const classes = ['efbh-ls-cell'];
      if (isSel(c.view)) classes.push('efbh-selected');
      let main = '<span class="efbh-muted">&ndash;</span>';
      let tip = '';
      if (c.played) {
        if (leader(c.pts) === i) classes.push('efbh-lead');
        main = fmt(c.pts[i]);
        if (c.proj[i] != null && c.g?.[i]?.kind === 'today') tip = `About ${Math.round(c.proj[i])} projected by the end of the day`;
      } else if (c.proj[i] != null) {
        classes.push('efbh-ls-ahead');
        if (leader(c.proj) === i) classes.push('efbh-lead');
        main = String(Math.round(c.proj[i]));
        tip = `About ${Math.round(c.proj[i])} projected`;
      }
      html +=
        `<td data-view="${c.view}" class="${classes.join(' ')}"${tip ? ` title="${esc(tip)}"` : ''}>` +
        `<span class="efbh-ls-pts">${main}</span>${c.g ? gamesLine(c.g[i], names[i]) : '<span class="efbh-ls-g">&hellip;</span>'}</td>`;
    }
    if (totalOpt) {
      html +=
        `<td data-view="total" class="efbh-ls-cell efbh-ls-week${isSel('total') ? ' efbh-selected' : ''}${leader(weekPts) === i ? ' efbh-lead' : ''}">` +
        `<span class="efbh-ls-pts">${weekPts[i] != null ? fmt(weekPts[i]) : '&ndash;'}</span>` +
        `<span class="efbh-ls-g" title="${esc(`${names[i]}: ${weekGames[i] ?? '?'} games counted this week`)}">${weekGames[i] != null ? `${weekGames[i]} gms` : '&hellip;'}</span></td>`;
    }
    if (showProj) {
      html +=
        `<td class="efbh-ls-cell efbh-ls-proj${leader(weekProj) === i ? ' efbh-lead' : ''}">` +
        `<span class="efbh-ls-pts">${Math.round(weekProj[i])}</span>` +
        `<span class="efbh-ls-g" title="Games still to play that count">${gamesLeft[i] != null ? `${gamesLeft[i]} left` : ''}</span></td>`;
    }
    return html + '</tr>';
  };

  const html = `<table class="efbh-ls"><thead>${head}</thead><tbody>${ids.map(row).join('')}</tbody></table>`;
  if (box.dataset.efbh !== html) {
    box.dataset.efbh = html;
    box.innerHTML = html;
  }
}

export const DAY_TABS_CSS = `
.matchup-navigation:has(> .efbh-day-tabs) { flex: 1 1 auto; min-width: 0; display: block; width: 100%; }
.matchup-navigation:has(> .efbh-day-tabs) > .mn-label,
.matchup-navigation:has(> .efbh-day-tabs) > .dropdown { display: none !important; }
/* ESPN fixes this row at 54px; the linescore is taller. The "On The Court" key moves
   into the empty top-left corner of the table. */
.matchup-nav-section:has(.efbh-day-tabs) {
  height: auto !important; min-height: 54px; position: relative; padding-top: 8px; padding-bottom: 8px;
}
.matchup-nav-section:has(.efbh-day-tabs) > .key {
  position: absolute; left: 0; top: 18px; z-index: 1; white-space: nowrap; justify-content: flex-start !important;
}
.efbh-day-tabs { font-family: inherit; font-variant-numeric: tabular-nums; color: #121213; }
.efbh-ls { width: 100%; border-collapse: collapse; table-layout: fixed; }
.efbh-ls th, .efbh-ls td { padding: 0 4px; text-align: center; white-space: nowrap; }
.efbh-ls thead th {
  height: 40px; border-bottom: 1px solid #dcdddf; vertical-align: middle;
  box-shadow: inset 0 -3px 0 transparent;
}
.efbh-ls .efbh-ls-team { width: 150px; text-align: left; padding-left: 0; }
.efbh-ls tbody .efbh-ls-team { font-size: 13px; font-weight: 700; overflow: hidden; text-overflow: ellipsis; }
.efbh-ls tbody .efbh-ls-team span { vertical-align: middle; }
.efbh-ls-logo { width: 20px; height: 20px; border-radius: 50%; object-fit: cover; vertical-align: middle; margin-right: 8px; }
.efbh-ls-wd { display: block; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: .02em; color: #48494a; line-height: 14px; }
.efbh-ls-md { display: block; font-size: 11px; font-weight: 400; color: #8b8c8e; line-height: 14px; }
.efbh-ls th[data-view] { cursor: pointer; }
.efbh-ls th[data-view]:hover .efbh-ls-wd { color: #06c; }
.efbh-ls th.efbh-selected { box-shadow: inset 0 -3px 0 #06c; }
.efbh-ls th.efbh-selected .efbh-ls-wd { color: #06c; }
.efbh-ls tbody tr + tr td, .efbh-ls tbody tr + tr th { border-top: 1px solid #f0f1f2; }
.efbh-ls td { height: 42px; cursor: pointer; }
.efbh-ls td.efbh-ls-proj { cursor: default; }
.efbh-ls td.efbh-selected { background: #f3f7fc; }
.efbh-ls td[data-view]:not(.efbh-selected):hover { background: #f8f9fa; }
.efbh-ls .efbh-ls-week, .efbh-ls .efbh-ls-proj { border-left: 1px solid #e6e7e9; }
.efbh-ls-pts { display: block; font-size: 15px; line-height: 18px; color: #48494a; }
.efbh-ls .efbh-lead .efbh-ls-pts { color: #121213; font-weight: 700; }
.efbh-ls .efbh-ls-ahead .efbh-ls-pts { color: #8b8c8e; font-style: italic; }
.efbh-ls .efbh-ls-ahead.efbh-lead .efbh-ls-pts { color: #6c6d6f; font-weight: 700; }
.efbh-ls .efbh-ls-week .efbh-ls-pts { font-weight: 700; color: #121213; }
.efbh-ls .efbh-ls-week.efbh-lead .efbh-ls-pts { color: #00875a; }
.efbh-ls .efbh-ls-proj .efbh-ls-pts { color: #48494a; }
.efbh-ls-g { display: block; font-size: 11px; line-height: 14px; color: #8b8c8e; }
.efbh-ls sup { font-size: 9px; font-weight: 700; margin-left: 1px; }
.efbh-ls .efbh-sit { color: #d00; }
.efbh-ls .efbh-dtd { color: #e08a00; font-size: 11px; }
.efbh-day-tabs .efbh-muted { color: #a5a6a7; }
`;
