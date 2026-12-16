// Adds L5 AVG and GAMES THIS WEEK to ESPN's player card popup, next to
// ESPN's own POSITION RANK / AVERAGE POINTS / % ROSTERED stats.

/** ESPN player id of the open player card, from its headshot URL. */
export function openPlayerCardId() {
  const img = document.querySelector('.player-card-modal .player-header .player-headshot img:not(.fallback)');
  const m = /\/players\/full\/(\d+)\.png/.exec(img?.getAttribute('src') || '');
  return m ? Number(m[1]) : null;
}

/**
 * @param {number} playerId
 * @param {{stats: {label: string, value: string, title: string}[]} | null} info  null while loading
 */
export function decoratePlayerCard(playerId, info) {
  const column = document.querySelector('.player-card-modal .player-header .statColumn');
  if (!column) return;
  const html = (info?.stats || [{ label: 'L5 AVG', value: '…', title: 'Loading' }])
    .map(
      (s) =>
        `<div class="stat efbh-stat" title="${s.title}"><div class="player-stat-label">${s.label}</div>` +
        `<div class="player-stat-value">${s.value}</div></div>`,
    )
    .join('');
  const key = `${playerId}|${html}`;
  if (column.dataset.efbh === key) return;
  column.dataset.efbh = key;
  column.querySelectorAll(':scope > .efbh-stat').forEach((el) => el.remove());
  column.insertAdjacentHTML('beforeend', html);
}

// ESPN's header has a fixed height that fits three stacked stats; with ours added,
// lay the column out as a 2-wide grid so all five fit.
export const PLAYER_CARD_CSS = `
.player-card-modal .statColumn:has(> .efbh-stat) {
  display: grid !important; grid-template-columns: auto auto; column-gap: 20px;
  align-content: start; flex-shrink: 0; width: auto !important; max-width: none !important;
}
.player-card-modal .statColumn:has(> .efbh-stat) .player-stat-label { white-space: nowrap; }
/* ESPN's injury strip (OUT · EST. RETURN) covers the left part of the header's bottom
   edge. With five stats the last one sits alone in the left column, under the strip, so
   move it to the right column, which the strip doesn't reach. */
.player-card-modal .player-header:has(.playerinfo__injurystatus) .statColumn > .stat:nth-child(odd):last-child { grid-column: 2; }
`;
