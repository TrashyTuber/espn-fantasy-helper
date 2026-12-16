// League standings: replaces ESPN's League Standings table (kept in the page, hidden)
// with one in the same place that splits each record into head-to-head and bonus wins,
// and gives playoff and bye odds from our own season simulation.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/** 0.957 -> "96%", with <1% / >99% at the ends; exact 0 and 1 only when certain. */
const pct = (p) => (p === 0 ? '0%' : p === 1 ? '100%' : p < 0.005 ? '<1%' : p > 0.995 ? '>99%' : `${Math.round(p * 100)}%`);
const winPct = (w, l, t) => {
  const g = w + l + t;
  if (!g) return '.000';
  const v = (w + t / 2) / g;
  return v >= 1 ? '1.000' : v.toFixed(3).replace(/^0/, '');
};
const wlt = (w, l, t) => `${w}-${l}${t ? `-${t}` : ''}`;
const ordinal = (n) => {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

/**
 * @param {object} d
 * @param {object[]} d.rows  in seed order: {id, name, logo, href, seed, wins, losses, ties,
 *   gb, h2h: {w, l, t}, bonus: {w, l}, pf, perWeek, odds: {playoff, bye, wins, losses, seedDist} | null}
 * @param {number|null} d.mine
 * @param {number} d.playoffTeams
 * @param {number} d.byes
 * @param {number} d.cut             bonus wins per week (0 = none)
 * @param {number} d.weeksLeft
 * @param {number} d.runs
 * @param {string|null} d.error      the odds could not be worked out
 */
export function decorateStandings(d) {
  const espn = document.querySelector('.league-standings-page .h2hTables');
  if (!espn) return;
  espn.classList.add('efbh-hidden');
  let box = espn.parentElement.querySelector(':scope > .efbh-standings');
  if (!box) {
    box = document.createElement('section');
    box.className = 'efbh-standings';
    espn.insertAdjacentElement('afterend', box);
  }
  const html = render(d);
  if (box.dataset.efbh !== html) {
    box.dataset.efbh = html;
    box.innerHTML = html;
    // Uploaded team logos can fail to load; show ESPN's default shield, as ESPN does.
    for (const img of box.querySelectorAll('img.efbh-logo')) {
      const fallback = () => {
        if (img.src !== SHIELD) img.src = SHIELD;
      };
      img.addEventListener('error', fallback);
      if (img.complete && !img.naturalWidth) fallback();
    }
  }
}

const SHIELD = 'https://g.espncdn.com/lm-static/fba/images/fba-shield-icon.svg';

function render(d) {
  const bonus = d.cut > 0;
  const sub =
    `${d.playoffTeams} of ${d.rows.length} teams make the playoffs` +
    `${d.byes ? `; the top ${d.byes} get a first-round bye` : ''}. ` +
    `Ties are broken by head-to-head record, then points for.` +
    (bonus ? ` Each week is two results: the matchup, and a bonus win for the top ${d.cut} scores.` : '');

  const oddsTip =
    `From ${d.runs.toLocaleString()} simulated seasons (${d.weeksLeft} week${d.weeksLeft === 1 ? '' : 's'} left): ` +
    `each team's weekly score is projected from its current roster (NBA schedule, injuries and return dates, best lineup by position), ` +
    `with week-to-week swings and room for each team to end up better or worse than projected`;
  const head =
    `<thead><tr>` +
    `<th class="efbh-c-rk">Rk</th>` +
    `<th class="efbh-c-team">Team</th>` +
    `<th class="efbh-c-rec" title="Overall record">Record</th>` +
    `<th class="efbh-c-pct" title="Win percentage">Pct</th>` +
    `<th class="efbh-c-gb" title="Games behind first place">GB</th>` +
    (bonus
      ? `<th class="efbh-c-split efbh-group" title="Head-to-head matchup record">H2H</th>` +
        `<th class="efbh-c-split" title="Weekly bonus record: a win for finishing in the top ${d.cut} scores">Top ${d.cut}</th>`
      : '') +
    `<th class="efbh-c-pf efbh-group" title="Points for, completed weeks">PF</th>` +
    `<th class="efbh-c-wk" title="Projected points per week for the rest of the season, from the current roster">Proj/Wk</th>` +
    `<th class="efbh-c-proj" title="Average final record over the simulated seasons">Proj Record</th>` +
    `<th class="efbh-c-odds efbh-group" title="${esc(`Chance of a top-${d.playoffTeams} seed. ${oddsTip}`)}">Playoff %</th>` +
    (d.byes ? `<th class="efbh-c-bye" title="${esc(`Chance of a top-${d.byes} seed (first-round bye). ${oddsTip}`)}">Bye %</th>` : '') +
    `</tr></thead>`;
  const cols = (head.match(/<th/g) || []).length;

  const body = d.rows
    .map((r, i) => {
      const o = r.odds;
      const seedTip = o
        ? 'Final seed: ' +
          o.seedDist
            .map((p, s) => ({ p, s }))
            .filter((x) => x.p >= 0.005)
            .map((x) => `${ordinal(x.s + 1)} ${pct(x.p)}`)
            .join(', ')
        : '';
      const bar = o
        ? `<span class="efbh-bar" aria-hidden="true"><span style="width:${(o.playoff * 100).toFixed(1)}%"></span></span>`
        : '';
      const row =
        `<tr class="${r.id === d.mine ? 'efbh-mine' : ''}">` +
        `<td class="efbh-c-rk">${r.seed}</td>` +
        `<td class="efbh-c-team"><a href="${esc(r.href)}">${r.logo ? `<img class="efbh-logo" src="${esc(r.logo)}" alt="">` : ''}<span>${esc(r.name)}</span></a></td>` +
        `<td class="efbh-c-rec"><b>${wlt(r.wins, r.losses, r.ties)}</b></td>` +
        `<td class="efbh-c-pct">${winPct(r.wins, r.losses, r.ties)}</td>` +
        `<td class="efbh-c-gb">${r.gb ? (Number.isInteger(r.gb) ? r.gb : r.gb.toFixed(1)) : '–'}</td>` +
        (bonus
          ? `<td class="efbh-c-split efbh-group">${wlt(r.h2h.w, r.h2h.l, r.h2h.t)}</td><td class="efbh-c-split">${wlt(r.bonus.w, r.bonus.l, 0)}</td>`
          : '') +
        `<td class="efbh-c-pf efbh-group">${Math.round(r.pf).toLocaleString()}</td>` +
        `<td class="efbh-c-wk">${r.perWeek != null ? Math.round(r.perWeek).toLocaleString() : '…'}</td>` +
        `<td class="efbh-c-proj">${o ? `${o.wins.toFixed(1)}-${o.losses.toFixed(1)}` : '…'}</td>` +
        `<td class="efbh-c-odds efbh-group" title="${esc(seedTip)}">${o ? `${bar}<span class="efbh-num">${pct(o.playoff)}</span>` : '…'}</td>` +
        (d.byes ? `<td class="efbh-c-bye">${o ? pct(o.bye) : '…'}</td>` : '') +
        `</tr>`;
      const line =
        i === d.byes - 1 && d.byes
          ? `<tr class="efbh-line"><td colspan="${cols}"><span>Bye line · top ${d.byes}</span></td></tr>`
          : i === d.playoffTeams - 1 && i < d.rows.length - 1
            ? `<tr class="efbh-line efbh-line-po"><td colspan="${cols}"><span>Playoff line · top ${d.playoffTeams}</span></td></tr>`
            : '';
      return row + line;
    })
    .join('');

  const foot = d.error
    ? `<div class="efbh-st-foot efbh-neg">Playoff odds unavailable: ${esc(d.error)}</div>`
    : `<div class="efbh-st-foot">Playoff % and Bye % come from ${d.runs.toLocaleString()} simulated seasons; hover a column header for how, or a team's Playoff % for its likely seeds.</div>`;

  return (
    `<div class="efbh-st-head"><h2 class="efbh-st-title">League Standings</h2><div class="efbh-st-sub">${esc(sub)}</div></div>` +
    `<div class="efbh-st-scroll"><table class="efbh-st-table">${head}<tbody>${body}</tbody></table></div>` +
    foot
  );
}

export const STANDINGS_CSS = `
.league-standings-page .h2hTables.efbh-hidden { display: none !important; }
.efbh-standings {
  width: 100%; margin: 0 0 24px; border: 1px solid #dcdddf; border-radius: 8px; background: #fff; overflow: hidden;
  font-variant-numeric: tabular-nums;
}
.efbh-st-head { padding: 16px 20px 14px; }
.efbh-st-title { font-size: 18px; font-weight: 700; line-height: 22px; color: #121213; margin: 0; }
.efbh-st-sub { font-size: 12px; color: #6c6d6f; margin-top: 3px; }
.efbh-st-scroll { overflow-x: auto; }
.efbh-st-table { width: 100%; min-width: 900px; border-collapse: collapse; font-size: 14px; color: #121213; }
.efbh-st-table th {
  text-align: right; padding: 8px 10px; font-size: 11px; font-weight: 600; text-transform: uppercase;
  letter-spacing: .02em; color: #6c6d6f; border-top: 1px solid #e6e7e9; border-bottom: 1px solid #e6e7e9;
  background: #fff; white-space: nowrap; cursor: default;
}
.efbh-st-table td { text-align: right; padding: 0 10px; height: 48px; border-bottom: 1px solid #f0f1f2; white-space: nowrap; }
.efbh-st-table tbody tr:last-child td { border-bottom: 0; }
.efbh-st-table th:first-child, .efbh-st-table td:first-child { padding-left: 20px; }
.efbh-st-table th:last-child, .efbh-st-table td:last-child { padding-right: 20px; }
.efbh-st-table .efbh-group { border-left: 1px solid #f0f1f2; }
.efbh-st-table th.efbh-group { border-left-color: #e6e7e9; }
.efbh-st-table .efbh-c-rk { text-align: left; width: 24px; color: #6c6d6f; font-size: 13px; }
.efbh-st-table .efbh-c-team { text-align: left; width: 100%; max-width: 0; }
.efbh-st-table .efbh-c-team a { display: inline-flex; align-items: center; gap: 10px; max-width: 100%; color: #121213; font-weight: 600; text-decoration: none; }
.efbh-st-table .efbh-c-team a span { overflow: hidden; text-overflow: ellipsis; }
.efbh-st-table .efbh-c-team a:hover span { color: #06c; text-decoration: underline; }
.efbh-st-table .efbh-logo { width: 24px; height: 24px; border-radius: 50%; object-fit: cover; flex: none; background: #f0f1f2; }
.efbh-st-table .efbh-c-rec b { font-weight: 700; }
.efbh-st-table .efbh-c-pct, .efbh-st-table .efbh-c-gb { color: #48494a; }
.efbh-st-table .efbh-c-split, .efbh-st-table .efbh-c-pf, .efbh-st-table .efbh-c-wk, .efbh-st-table .efbh-c-proj { color: #48494a; }
.efbh-st-table .efbh-c-odds { width: 150px; }
.efbh-st-table td.efbh-c-odds { font-weight: 700; }
.efbh-st-table .efbh-bar {
  display: inline-block; vertical-align: middle; width: 80px; height: 6px; margin-right: 10px;
  border-radius: 3px; background: #e6e7e9; overflow: hidden;
}
.efbh-st-table .efbh-bar span { display: block; height: 100%; background: #06c; border-radius: 3px; }
.efbh-st-table .efbh-num { display: inline-block; min-width: 3em; }
.efbh-st-table td.efbh-c-bye { color: #48494a; font-weight: 600; }
.efbh-st-table tr.efbh-mine td { background: #f3f7fc; }
.efbh-st-table tr.efbh-mine td:first-child { box-shadow: inset 3px 0 0 #06c; }
.efbh-st-table tr.efbh-line td { height: auto; padding: 0; border-bottom: 1px solid #e6e7e9; background: #f8f9fa; }
.efbh-st-table tr.efbh-line span {
  display: block; padding: 3px 20px; font-size: 10px; font-weight: 600; letter-spacing: .04em;
  text-transform: uppercase; color: #6c6d6f; text-align: left;
}
.efbh-st-table tr.efbh-line-po td { border-top: 1px solid #c9cacc; border-bottom-color: #c9cacc; }
.efbh-st-foot { padding: 10px 20px 12px; font-size: 11px; color: #8b8c8e; border-top: 1px solid #f0f1f2; }
.efbh-st-foot.efbh-neg { color: #d00; }
`;
