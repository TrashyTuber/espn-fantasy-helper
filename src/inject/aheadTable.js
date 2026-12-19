// A week that hasn't started, on ESPN's league scoreboard: the "Top-5 race" section
// becomes a projection of every team (same table styles), and each team's empty "Top
// Performers" box in ESPN's matchup cards shows its projection, who's out and who is most
// likely to miss games.

import { ordinal } from '../league.js';
import { rangeBar } from './raceTable.js';
import { oneIn } from '../risk.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const pct = (p) => (p < 0.005 ? '<1%' : p > 0.995 ? '>99%' : `${Math.round(p * 100)}%`);
const signed = (n) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
const num = (n) => Math.round(n).toLocaleString();
/** Players this much more likely than average to miss games are called out. */
const RISKY = 1.25;

const lastName = (name) => {
  const parts = String(name).split(' ');
  return parts.length > 1 && !/^(Jr\.?|Sr\.?|II|III|IV)$/.test(parts[parts.length - 1]) ? parts.slice(1).join(' ') : name;
};

/** Out players whose absence reaches into the week, most valuable first. */
const outList = (r) => r.players.filter((p) => p.absent && p.nba > 0).sort((a, b) => b.mean - a.mean);
/** The healthy players most likely to miss games, among those who would play. */
const riskList = (r) =>
  r.players
    .filter((p) => !p.absent && p.nba > 0 && p.rr >= RISKY && p.mean >= 15)
    .sort((a, b) => b.rr * b.mean - a.rr * a.mean)
    .slice(0, 2);

function absenceText(p) {
  if (!p.absent.dated) return `${lastName(p.name)} (out, no return date)`;
  return `${lastName(p.name)} (back ${p.absent.text})`;
}

/** Every player's week, for the tooltip. */
function rosterTip(r) {
  const lines = r.players
    .filter((p) => p.nba > 0 || p.absent)
    .map((p) => {
      const games = `${p.name}: ${p.nba} game${p.nba === 1 ? '' : 's'}, ~${p.counts.toFixed(1)} count`;
      if (p.absent) {
        const back = p.absent.dated ? `expected back ${p.absent.text}` : `no return date (counted back ${p.absent.text})`;
        return `${games}; out, ${back}; then misses ${oneIn(p.miss)}`;
      }
      return `${games}; misses ${oneIn(p.miss)}${p.dtd ? '; day-to-day' : ''}`;
    });
  return `${r.name}, games this week (expected to count in your lineup):\n${lines.join('\n')}`;
}

function availability(r) {
  const out = outList(r);
  const risk = riskList(r);
  const parts = [];
  if (out.length) parts.push(`<span class="efbh-neg">Out:</span> ${esc(out.map(absenceText).join(', '))}`);
  if (risk.length) parts.push(`<span class="efbh-warn">Risk:</span> ${esc(risk.map((p) => `${lastName(p.name)} ${oneIn(p.miss)}`).join(', '))}`);
  return parts.join(' &middot; ') || '<span class="efbh-muted">Everyone available</span>';
}

/**
 * @param {object} d
 * @param {object[]} d.rows   one per team: proj, oppProj, range, win, top, games, players
 * @param {number|null} d.mine
 * @param {number} d.cut
 * @param {number} d.runs
 * @param {number} d.week
 * @param {string} d.range    the week's dates
 * @param {number} d.weeksOut
 * @param {(id: number) => string} d.teamName
 * @param {string|null} d.error
 */
export function decorateAhead(d) {
  const anchor = document.querySelector('.league-scoreboard-page .scoreboard > .pb5');
  if (!anchor) return;
  let box = anchor.parentElement.querySelector(':scope > .efbh-race');
  if (!box) {
    box = document.createElement('section');
    box.className = 'efbh-race';
    anchor.insertAdjacentElement('afterend', box);
  }
  const html = render(d);
  if (box.dataset.efbh !== html) {
    box.dataset.efbh = html;
    box.innerHTML = html;
  }
  decorateCards(d);
}

function render(d) {
  const how =
    `From ${d.runs.toLocaleString()} simulated weeks: today's rosters, the NBA schedule, today's injuries and expected return dates, ` +
    `each player's own chance of missing games (his games missed this season and last), the best lineup by position each day, ` +
    `and an occasional streamer in an open slot.`;
  const title =
    `<div class="efbh-race-head"><div><h2 class="efbh-race-title">Matchup ${d.week} Projection</h2>` +
    `<div class="efbh-race-sub">${esc(d.range)}, from today's rosters. ` +
    `${d.weeksOut > 1 ? `${d.weeksOut} weeks out` : 'A week out'}, results are close to a coin flip: lineups change and new injuries come.</div></div></div>`;
  if (d.error) return title + `<div class="efbh-race-empty">Projection unavailable: ${esc(d.error)}</div>`;

  const ready = d.rows.every((r) => r.proj != null);
  const rows = ready ? [...d.rows].sort((a, b) => b.proj - a.proj) : d.rows;
  const head =
    `<thead><tr><th class="efbh-c-rk">Rk</th><th class="efbh-c-team">Team</th>` +
    `<th class="efbh-c-proj" title="${esc(`Projected score: average of the simulated weeks, with a bar for the range. ${how}`)}">Proj</th>` +
    `<th class="efbh-c-gms" title="Games expected to count: at most one per starting slot per day, after expected absences">Gms</th>` +
    (d.cut ? `<th class="efbh-c-odds" title="Chance of a top-${d.cut} score (the bonus win)">Top-${d.cut} %</th>` : '') +
    `<th class="efbh-c-vs efbh-c-vs-ahead">Head to Head</th>` +
    `<th class="efbh-c-avail" title="Players out during the week, and the healthy ones most likely to miss games (how often they miss one). Hover a team's cell for its whole roster.">Availability</th></tr></thead>`;
  const cols = (head.match(/<th/g) || []).length;
  const scale = ready
    ? {
        lo: Math.min(...rows.map((r) => r.range[1])),
        hi: Math.max(...rows.map((r) => r.range[5])),
        line: d.cut && rows.length >= d.cut ? rows.map((r) => r.range[3]).sort((a, b) => b - a)[d.cut - 1] : null,
        cut: d.cut,
      }
    : null;
  const body = rows
    .map((r, i) => {
      const wait = `<td class="efbh-muted">&hellip;</td>`;
      const margin = r.proj != null && r.oppProj != null ? Math.round(r.proj - r.oppProj) : null;
      const vs =
        `<td class="efbh-c-vs">${
          margin != null ? `<span class="${r.win >= 0.5 ? 'efbh-pos' : 'efbh-neg'}">${pct(r.win)} to win</span> ` : ''
        }<span class="efbh-muted">vs ${esc(d.teamName(r.opp))}</span>${
          margin != null ? `<div class="efbh-sub">proj ${signed(margin)}</div>` : ''
        }</td>`;
      const line =
        ready && d.cut && i === d.cut - 1 && i < rows.length - 1
          ? `<tr class="efbh-line"><td colspan="${cols}"><span>Bonus line &middot; top ${d.cut} projected</span></td></tr>`
          : '';
      return (
        `<tr class="${r.id === d.mine ? 'efbh-mine' : ''}"><td class="efbh-c-rk">${ready ? i + 1 : ''}</td>` +
        `<td class="efbh-c-team"><a href="/basketball/team?leagueId=${new URLSearchParams(location.search).get('leagueId')}&teamId=${r.id}">` +
        `${r.logo ? `<img class="efbh-logo" alt="" src="${esc(r.logo)}">` : '<span class="efbh-logo"></span>'}<span>${esc(r.name)}</span></a></td>` +
        (r.proj == null ? wait : `<td class="efbh-c-proj">${scale ? rangeBar(r.range, scale) : ''}<span>${Math.round(r.proj)}</span></td>`) +
        (r.games == null ? wait : `<td>${r.games.toFixed(1)}</td>`) +
        (d.cut ? (r.top == null ? wait : `<td class="efbh-c-odds"><span class="efbh-odds ${r.top >= 0.5 ? 'efbh-pos' : 'efbh-neg'}">${pct(r.top)}</span></td>`) : '') +
        vs +
        `<td class="efbh-c-avail" title="${esc(rosterTip(r))}">${availability(r)}</td></tr>` +
        line
      );
    })
    .join('');
  return title + `<div class="efbh-race-scroll"><table class="efbh-race-table efbh-ahead-table">${head}<tbody>${body}</tbody></table></div>`;
}

/** ESPN's empty "Top Performers" box for each team gets its projection and absences. */
function decorateCards(d) {
  const byAbbrev = new Map(d.rows.map((r) => [String(r.abbrev || '').toUpperCase(), r]));
  for (const comp of document.querySelectorAll('.league-scoreboard-page .top-performers-component')) {
    const empty = comp.querySelector('.no-leaders-state');
    const r = byAbbrev.get(comp.querySelector('.team-name')?.textContent.trim().toUpperCase());
    if (!empty || !r) continue;
    // ESPN's label says "Top Performers"; there are none yet.
    const label = comp.querySelector('.ranking-type-text');
    if (label && label.textContent !== 'Projection') label.textContent = 'Projection';
    let box = empty.querySelector(':scope > .efbh-ahead-card');
    if (!box) {
      box = document.createElement('div');
      box.className = 'efbh-ahead-card';
      empty.appendChild(box);
      empty.classList.add('efbh-ahead-host');
    }
    const lead =
      r.proj == null
        ? 'Projecting&hellip;'
        : `<b>Proj ${num(r.proj)}</b> <span class="efbh-muted">(8 in 10: ${num(r.range[1])}&ndash;${num(r.range[5])})</span> &middot; ` +
          `<span class="${r.win >= 0.5 ? 'efbh-pos' : 'efbh-neg'}">${pct(r.win)} to win</span> &middot; ${r.games.toFixed(1)} games` +
          (d.cut ? ` &middot; ${pct(r.top)} top ${d.cut}` : '');
    const html = `<div>${lead}</div><div class="efbh-ahead-avail" title="${esc(rosterTip(r))}">${availability(r)}</div>`;
    if (box.dataset.efbh !== html) {
      box.dataset.efbh = html;
      box.innerHTML = html;
    }
  }
}

export const AHEAD_CSS = `
.efbh-ahead-table th.efbh-c-vs-ahead { width: 210px; }
.efbh-ahead-table th.efbh-c-avail { width: 100%; text-align: left; }
.efbh-ahead-table td.efbh-c-avail { text-align: left; white-space: normal; font-size: 12px; line-height: 16px; color: #48494a; padding-top: 6px; padding-bottom: 6px; }
.efbh-race-table .efbh-warn, .efbh-ahead-card .efbh-warn { color: #b25e00; font-weight: 600; }
.efbh-ahead-table td.efbh-c-avail .efbh-neg { font-weight: 600; }
.no-leaders-state.efbh-ahead-host > p { display: none; }
.efbh-ahead-card { font-size: 12px; line-height: 17px; color: #48494a; font-variant-numeric: tabular-nums; }
.efbh-ahead-card b { color: #121213; font-weight: 700; }
.efbh-ahead-card .efbh-muted { color: #6c6d6f; }
.efbh-ahead-card .efbh-pos { color: #00875a; font-weight: 600; }
.efbh-ahead-card .efbh-neg { color: #d00; font-weight: 600; }
.efbh-ahead-avail { margin-top: 2px; }
`;
