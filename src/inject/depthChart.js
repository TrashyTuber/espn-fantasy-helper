// Player card popup: the player's NBA team depth chart, as a section of the card under
// ESPN's own Stats section, built from ESPN's Card / Table markup so it looks native.
// Rows are positions (PG..C), columns are depth (starter first, left to right). Each player is listed
// once, at the position where ESPN ranks him highest. Each shows his season fantasy
// average and who has him in this league: free agents stand out, players on other
// teams are greyed out, yours are blue. Injured players get ESPN's O / DTD tags. The
// open player is highlighted.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const ROWS = 4; // depth shown per position (more if the open player is deeper)

/**
 * @typedef {{id: number, name: string, short: string, injury: string, avg: number | null,
 *   owner: {abbrev: string, name: string, mine: boolean} | null}} DepthPlayer
 * @param {number} playerId   the open player
 * @param {{team: string, positions: {pos: string, players: DepthPlayer[]}[]} | null | 'error'} depth
 *   null while loading
 */
export function decorateDepthChart(playerId, depth) {
  const center = document.querySelector('.player-card-modal .player-card-center');
  if (!center) return;
  let box = center.querySelector(':scope > .efbh-depth');
  if (depth === 'error' || (depth && !depth.positions.length)) {
    box?.remove();
    return;
  }
  // Under our This Week section if it's there, else under ESPN's Stats section, or at the top.
  const stats =
    center.querySelector(':scope > .efbh-week') ||
    [...center.children].find((c) => c.querySelector('.Card__Header') && /Stats/.test(c.querySelector('h3')?.textContent || ''));
  if (!box) {
    box = document.createElement('div');
    box.className = 'efbh-depth';
  }
  if (stats ? box.previousElementSibling !== stats : box.parentElement !== center) {
    if (stats) stats.insertAdjacentElement('afterend', box);
    else center.prepend(box);
  }

  let body;
  if (!depth) {
    body = '<div class="efbh-depth-msg">Loading depth chart&hellip;</div>';
  } else {
    depth = { ...depth, positions: dedupe(depth.positions) };
    const rowsNeeded = Math.max(
      ROWS,
      ...depth.positions.map((p) => p.players.findIndex((x) => x.id === playerId) + 1),
    );
    const rows = Math.min(rowsNeeded, Math.max(...depth.positions.map((p) => p.players.length)));
    const cell = (x) => {
      if (!x) return '<td class="Table__TD efbh-depth-empty"></td>';
      const inj =
        x.injury === 'OUT' || x.injury === 'INJURY_RESERVE' || x.injury === 'SUSPENSION'
          ? '<span class="efbh-depth-inj efbh-depth-out">O</span>'
          : x.injury === 'DAY_TO_DAY' || x.injury === 'QUESTIONABLE' || x.injury === 'DOUBTFUL'
            ? '<span class="efbh-depth-inj efbh-depth-dtd">DTD</span>'
            : '';
      const owner = x.owner
        ? `<span class="${x.owner.mine ? 'efbh-depth-mine' : ''}">${esc(x.owner.abbrev)}</span>`
        : '<span class="efbh-depth-fa">FA</span>';
      const avg = x.avg != null ? `<span title="Fantasy points per game this season">${x.avg.toFixed(1)}</span> &middot; ` : '';
      const cls = [
        'Table__TD',
        x.id === playerId ? 'efbh-depth-me' : '',
        x.owner && !x.owner.mine ? 'efbh-depth-taken' : '',
        !x.owner ? 'efbh-depth-free' : '',
      ].filter(Boolean).join(' ');
      const tip = `${x.name}${x.owner ? ` (${x.owner.mine ? 'your team' : x.owner.name})` : ' (free agent)'}`;
      return (
        `<td class="${cls}" title="${esc(tip)}">` +
        `<div class="efbh-depth-name">${esc(x.short)}${inj}</div>` +
        `<div class="efbh-depth-meta">${avg}${owner}</div></td>`
      );
    };
    const depths = Array.from({ length: rows }, (_, r) => r);
    body =
      `<table class="Table efbh-depth-table"><thead class="Table__THEAD"><tr class="Table__TR">` +
      `<th class="Table__TH efbh-depth-pos"></th>` +
      depths.map((r) => `<th class="Table__TH">${r === 0 ? 'Start' : r + 1}</th>`).join('') +
      `</tr></thead><tbody class="Table__TBODY">` +
      depth.positions
        .map(
          (p) =>
            `<tr class="Table__TR"><td class="Table__TD efbh-depth-pos">${esc(p.pos)}</td>` +
            depths.map((r) => cell(p.players[r])).join('') +
            '</tr>',
        )
        .join('') +
      `</tbody></table>`;
  }
  const html =
    `<section class="Card"><header class="Card__Header"><div class="Card__Header__Title__Wrapper">` +
    `<h3 class="Card__Header__Title Card__Header__Title--no-theme"><div class="flex justify-between items-center">Depth Chart` +
    `${depth?.team ? `<span class="efbh-depth-team">${esc(depth.team)}</span>` : ''}</div></h3></div></header>` +
    `<div class="Wrapper Card__Content">${body}</div></section>`;
  const key = `${playerId}|${html}`;
  if (box.dataset.efbh !== key) {
    box.dataset.efbh = key;
    box.innerHTML = html;
  }
}

/** Keep each player only at his best (lowest) depth; ties go to the earlier position. */
function dedupe(positions) {
  const best = new Map(); // id -> [rank, posIndex]
  positions.forEach((p, pi) =>
    p.players.forEach((x, r) => {
      const b = best.get(x.id);
      if (!b || r < b[0]) best.set(x.id, [r, pi]);
    }),
  );
  return positions.map((p, pi) => ({ ...p, players: p.players.filter((x) => best.get(x.id)[1] === pi) }));
}

export const DEPTH_CHART_CSS = `
.efbh-depth .efbh-depth-team { font-size: 12px; font-weight: 400; color: #6c6d6f; }
.efbh-depth .efbh-depth-msg { font-size: 12px; color: #6c6d6f; padding: 8px 0; }
.efbh-depth .efbh-depth-table { width: 100%; table-layout: fixed; border-collapse: collapse; }
.efbh-depth .efbh-depth-table th { text-align: left; font-size: 11px; font-weight: 600; color: #48494a; padding: 4px 8px; }
.efbh-depth .efbh-depth-table td { vertical-align: top; padding: 6px 8px; border-top: 1px solid #f0f1f2; overflow: hidden; }
.efbh-depth .efbh-depth-table .efbh-depth-pos { width: 30px; padding-left: 0; padding-right: 0; font-size: 11px; font-weight: 600; color: #48494a; vertical-align: middle; }
.efbh-depth .efbh-depth-name { font-size: 12px; color: #121213; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; line-height: 15px; }
.efbh-depth .efbh-depth-meta { font-size: 11px; color: #8b8c8e; white-space: nowrap; line-height: 14px; }
/* Same padding as every cell, so the bar sits clear of the name and nothing shifts. */
.efbh-depth td.efbh-depth-me { background: #f3f7fc; box-shadow: inset 2px 0 0 #06c; }
.efbh-depth td.efbh-depth-me .efbh-depth-name { font-weight: 700; color: #06c; }
.efbh-depth .efbh-depth-inj { font-size: 9px; font-weight: 700; margin-left: 3px; vertical-align: 1px; }
.efbh-depth .efbh-depth-out { color: #d00; }
.efbh-depth .efbh-depth-dtd { color: #e08a00; }
.efbh-depth .efbh-depth-fa { color: #00875a; font-weight: 700; }
.efbh-depth td.efbh-depth-taken .efbh-depth-name { color: #a5a6a7; }
.efbh-depth td.efbh-depth-taken .efbh-depth-meta { color: #c2c3c5; }
.efbh-depth td.efbh-depth-taken .efbh-depth-inj { opacity: .5; }
.efbh-depth td.efbh-depth-free .efbh-depth-name { font-weight: 600; }
.efbh-depth .efbh-depth-mine { color: #06c; font-weight: 600; }
`;
