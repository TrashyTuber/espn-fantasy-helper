// Add Players page: one slim "This week" line between ESPN's Stats/Trending tabs and the
// free-agent table: adds left today, when a pickup would count, my open lineup slots for
// each remaining day, and the best few pickups by Net. The per-player numbers live in
// ESPN's own table (GAMES / DROP / NET columns, see pages/freeAgents.js).

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

export const signedPts = (v) => (v >= 0.05 ? `+${v.toFixed(1)}` : v <= -0.05 ? `−${(-v).toFixed(1)}` : '0.0');

/**
 * @param {object} v
 * @param {boolean} [v.loading]
 * @param {string} v.status   adds / timing (HTML, escaped)
 * @param {{letter, open, tip, counts}[]} v.days   remaining days
 * @param {{name, net, netValue, tip}[]} v.best    top picks
 * @param {string} [v.bestNote]   shown after the picks (escaped HTML)
 * @param {string} [v.sortNote]   shown while ESPN's table is sorted by Net
 */
export function decoratePickups(v) {
  const results = document.querySelector('.freeagents__results');
  const table = results?.querySelector(':scope > .players-table__sortable');
  let strip = results?.querySelector(':scope > .efbh-fa');
  if (!table) {
    strip?.remove();
    return;
  }
  if (!strip) {
    strip = document.createElement('div');
    strip.className = 'efbh-fa';
  }
  if (strip.nextElementSibling !== table) table.insertAdjacentElement('beforebegin', strip);

  let html = `<span class="efbh-fa-label">This week</span><span class="efbh-fa-item">${v.status}</span>`;
  if (v.loading) {
    html += `<span class="efbh-fa-item efbh-fa-muted">working out pickups&hellip;</span>`;
  } else {
    if (v.days.length) {
      html +=
        `<span class="efbh-fa-item" title="Starting slots no one on your roster fills, each day">Open slots` +
        v.days
          .map(
            (d) =>
              `<span class="efbh-fa-day${d.open ? ' efbh-fa-has-open' : ''}${d.counts ? '' : ' efbh-fa-past'}" title="${esc(d.tip)}">` +
              `${esc(d.letter)} <b>${d.open}</b></span>`,
          )
          .join('') +
        `</span>`;
    }
    if (v.best.length) {
      html +=
        `<span class="efbh-fa-item">Best ` +
        v.best
          .map(
            (b) =>
              `<span class="efbh-fa-pick" title="${esc(b.tip)}">${esc(b.name)} ` +
              `<b class="${b.netValue > 0.05 ? 'efbh-fa-pos' : 'efbh-fa-neg'}">${b.net}</b></span>`,
          )
          .join(', ') +
        `</span>`;
    }
    if (v.bestNote) html += `<span class="efbh-fa-item efbh-fa-muted">${v.bestNote}</span>`;
    if (v.sortNote) html += `<span class="efbh-fa-item efbh-fa-sorting">${esc(v.sortNote)}</span>`;
  }
  if (strip.dataset.efbh !== html) {
    strip.dataset.efbh = html;
    strip.innerHTML = html;
  }
}

export const PICKUPS_CSS = `
.efbh-fa { display: flex; flex-wrap: wrap; align-items: baseline; row-gap: 2px; margin: 0 0 10px; padding: 8px 0; border-bottom: 1px solid #dcdddf; font-size: 12px; line-height: 18px; color: #48494a; font-variant-numeric: tabular-nums; }
.efbh-fa-label { font-size: 10px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: #6c6d6f; margin-right: 10px; }
.efbh-fa-item + .efbh-fa-item::before { content: "\\00b7"; margin: 0 8px; color: #a5a6a7; }
.efbh-fa-item b { color: #121213; font-weight: 700; }
.efbh-fa-muted { color: #8b8c8e; }
.efbh-fa-day { margin-left: 8px; color: #6c6d6f; }
.efbh-fa .efbh-fa-day b { font-weight: 400; color: #a5a6a7; }
.efbh-fa .efbh-fa-day.efbh-fa-has-open b { font-weight: 700; color: #06c; }
.efbh-fa-day.efbh-fa-past { opacity: .5; }
.efbh-fa-pick { white-space: nowrap; }
.efbh-fa .efbh-fa-item b.efbh-fa-pos, .players-table .efbh-fa-pos { color: #00875a; font-weight: 700; }
.efbh-fa .efbh-fa-item b.efbh-fa-neg { color: #6c6d6f; }
.players-table .efbh-col-fagames, .players-table .efbh-col-fadrop { width: 84px; min-width: 84px; }
.players-table .efbh-col-fanet { width: 64px; min-width: 64px; }
.players-table .efbh-fa-g { margin: 0 1px; color: #a5a6a7; }
.players-table .efbh-fa-g.efbh-fa-used { color: #000; font-weight: 600; }
.players-table .efbh-fa-drop { color: #48494a; white-space: nowrap; }
.players-table .efbh-fa-sub { display: block; font-size: 10px; line-height: 12px; color: #8b8c8e; white-space: nowrap; }
.players-table td.efbh-col-fanet .table--cell, .players-table td.efbh-col-fadrop .table--cell { flex-direction: column; }
.efbh-fa-sorting { color: #06c; }
.players-table th.efbh-col-fanet { cursor: pointer; }
.players-table th.efbh-col-fanet .efbh-sortable { display: flex; align-items: center; justify-content: center; }
.players-table th.efbh-col-fanet:hover .efbh-sortable span { text-decoration: underline; }
.players-table th.efbh-col-fanet .efbh-sorted { color: #121213; font-weight: 700; }
.players-table th.efbh-col-fanet .sort--icon { width: 12px; height: 12px; fill: currentColor; margin-left: 2px; }
/* While sorted by Net, ESPN's marks on its last sorted column are stale: hide them, and
   shade NET the way ESPN shades a sorted column. */
.efbh-netsort-on .players-table thead th:not(.efbh-col) .header.sorted .sort--icon { display: none; }
.efbh-netsort-on .players-table thead th:not(.efbh-col) .header.sorted span { text-decoration: none; }
.efbh-netsort-on .players-table col.Table--sorted { background: none; }
.efbh-netsort-on .players-table td.efbh-col-fanet, .efbh-netsort-on .players-table th.efbh-col-fanet { background: #e4f6fd; }
.efbh-netsort-on .players-table th.efbh-col-fanet .efbh-sorted span { text-decoration: underline; }
`;
