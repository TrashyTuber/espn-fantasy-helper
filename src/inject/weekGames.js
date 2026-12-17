// Player card popup: "This Week", one tile per NBA game the player has in the current
// matchup week (day, opponent, projection, and the final or live score), placed after
// ESPN's Stats section and before our Depth Chart, in ESPN's Card markup.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const fmt = (n) => (n == null ? '—' : n.toFixed(1));

/**
 * @typedef {{sp: number, day: string, date: string, home: boolean, opp: string, oppLogo: string,
 *   state: 'final'|'live'|'upcoming', proj: number|null, out: boolean, dtd: boolean,
 *   pts: number|null, played: boolean, slot: 'start'|'bench'|'ir'|null}} WeekGame
 * @param {number} playerId
 * @param {{range: string, games: WeekGame[], owned: boolean} | null | 'error'} week  null while loading
 */
export function decorateWeekGames(playerId, week) {
  const center = document.querySelector('.player-card-modal .player-card-center');
  if (!center) return;
  let box = center.querySelector(':scope > .efbh-week');
  if (week === 'error') {
    box?.remove();
    return;
  }
  const stats = [...center.children].find((c) => c.querySelector('.Card__Header') && /Stats/.test(c.querySelector('h3')?.textContent || ''));
  if (!box) {
    box = document.createElement('div');
    box.className = 'efbh-week';
  }
  if (stats ? box.previousElementSibling !== stats : box.parentElement !== center) {
    if (stats) stats.insertAdjacentElement('afterend', box);
    else center.prepend(box);
  }

  let body;
  if (!week) body = '<div class="efbh-week-msg">Loading this week&hellip;</div>';
  else if (!week.games.length) body = '<div class="efbh-week-msg">No games this week.</div>';
  else body = `<div class="efbh-week-games">${week.games.map((g) => tile(g, week.owned)).join('')}</div>`;

  const html =
    `<section class="Card"><header class="Card__Header"><div class="Card__Header__Title__Wrapper">` +
    `<h3 class="Card__Header__Title Card__Header__Title--no-theme"><div class="flex justify-between items-center">This Week` +
    `${week?.range ? `<span class="efbh-week-range">${esc(week.range)}</span>` : ''}</div></h3></div></header>` +
    `<div class="Wrapper Card__Content">${body}</div></section>`;
  const key = `${playerId}|${html}`;
  if (box.dataset.efbh !== key) {
    box.dataset.efbh = key;
    box.innerHTML = html;
  }
}

function tile(g, owned) {
  const projVal = g.out ? '<span class="efbh-week-out">Out</span>' : fmt(g.proj);
  const projTip = g.out
    ? 'Listed out for this game'
    : `Projected fantasy points\n${g.projWhy || ''}` + (g.dtd ? '\nDay-to-day' : '');
  let finalLabel = 'Final';
  let finalVal = '—';
  let finalTip = 'Not played yet';
  if (g.state === 'live' && g.out) {
    finalTip = 'Listed out';
  } else if (g.state === 'live') {
    finalLabel = 'Live';
    finalVal = fmt(g.pts ?? 0);
    finalTip = 'Game in progress';
  } else if (g.state === 'final') {
    finalVal = g.played ? fmt(g.pts) : 'DNP';
    finalTip = g.played ? 'Fantasy points scored' : 'Did not play';
  }
  const beat = g.state === 'final' && g.played && g.proj != null ? (g.pts >= g.proj ? 'efbh-week-up' : 'efbh-week-down') : '';
  // Whether the game counted for his fantasy team: started, or sat on the bench / IR.
  const slot =
    owned && g.state !== 'upcoming' && g.slot
      ? g.slot === 'start'
        ? '<div class="efbh-week-slot efbh-week-start" title="In the starting lineup: these points counted">Started</div>'
        : `<div class="efbh-week-slot efbh-week-bench" title="${g.slot === 'ir' ? 'On IR' : 'On the bench'}: these points did not count">${g.slot === 'ir' ? 'IR' : 'Bench'}</div>`
      : '';
  return (
    `<div class="efbh-week-game efbh-week-${g.state}">` +
    `<div class="efbh-week-head" title="${esc(g.date)}"><span>${esc(g.day)} ${g.home ? 'vs' : '@'} ${esc(g.opp)}</span>` +
    `<img src="${esc(g.oppLogo)}" alt="" loading="lazy">${g.dtd && !g.out && g.state === 'upcoming' ? '<span class="efbh-week-dtd">DTD</span>' : ''}</div>` +
    `<div class="efbh-week-row" title="${esc(projTip)}"><span>Proj</span><b>${projVal}</b></div>` +
    `<div class="efbh-week-row" title="${esc(finalTip)}"><span>${finalLabel}</span><b class="${beat}">${finalVal}</b></div>` +
    slot +
    `</div>`
  );
}

export const WEEK_GAMES_CSS = `
.efbh-week .efbh-week-range { font-size: 12px; font-weight: 400; color: #6c6d6f; }
.efbh-week .efbh-week-msg { font-size: 12px; color: #6c6d6f; padding: 8px 0; }
/* Four across (a week rarely has more games; a fifth wraps), same size for every player. */
.efbh-week .efbh-week-games { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; padding: 4px 0 2px; }
.efbh-week .efbh-week-game { border: 1px solid #e6e7e9; border-radius: 6px; padding: 7px 9px 6px; font-variant-numeric: tabular-nums; }
.efbh-week .efbh-week-live { border-color: #06c; box-shadow: inset 0 2px 0 #06c; }
.efbh-week .efbh-week-head {
  display: flex; align-items: center; gap: 4px; margin-bottom: 5px; font-size: 11px; font-weight: 700;
  color: #121213; text-transform: uppercase; white-space: nowrap;
}
.efbh-week .efbh-week-head img { width: 16px; height: 16px; flex: none; }
.efbh-week .efbh-week-row { display: flex; justify-content: space-between; align-items: baseline; font-size: 11px; color: #6c6d6f; line-height: 18px; }
.efbh-week .efbh-week-row b { font-size: 13px; color: #121213; font-weight: 600; }
.efbh-week .efbh-week-upcoming .efbh-week-row:last-of-type b { color: #b5b6b8; font-weight: 400; }
.efbh-week .efbh-week-live .efbh-week-row:last-of-type span { color: #06c; font-weight: 700; }
.efbh-week b.efbh-week-up { color: #00875a; }
.efbh-week b.efbh-week-down { color: #d00; }
.efbh-week .efbh-week-out { color: #d00; font-weight: 700; }
.efbh-week .efbh-week-dtd { color: #e08a00; font-size: 9px; margin-left: auto; }
.efbh-week .efbh-week-slot { margin-top: 3px; padding-top: 3px; border-top: 1px solid #f0f1f2; font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: .03em; }
.efbh-week .efbh-week-start { color: #00875a; }
.efbh-week .efbh-week-bench { color: #8b8c8e; }
`;
