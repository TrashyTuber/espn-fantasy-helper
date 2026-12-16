// Flags in the slot column of ESPN's lineup table (team page), for the day being viewed:
// amber "has game" on a bench player whose team plays, red "no game" / "out" on a starter
// who won't score. Drawn with a class and CSS (::after), so ESPN's own text is untouched.

/**
 * @param {(name: string, slot: string) => {kind: 'sit'|'empty', label: string, title: string} | null} flagFor
 */
export function decorateLineupFlags(flagFor) {
  for (const tr of document.querySelectorAll('.players-table table.Table--fixed-left tbody tr')) {
    const td = tr.querySelector(':scope > td:first-child');
    const cell = td?.querySelector('.table--cell');
    if (!cell) continue;
    const name = tr.querySelector('.player__column[title]')?.getAttribute('title');
    const f = name ? flagFor(name, cell.textContent.trim()) : null;
    const cls = f ? `efbh-flag efbh-flag-${f.kind}` : '';
    const want = (cell.className.replace(/\s*efbh-flag(-\w+)?/g, '') + (cls ? ` ${cls}` : '')).trim();
    if (cell.className !== want) cell.className = want;
    if ((cell.dataset.efbhFlag || '') !== (f?.label || '')) {
      if (f) cell.dataset.efbhFlag = f.label;
      else delete cell.dataset.efbhFlag;
    }
    const title = f?.title || '';
    if ((td.dataset.efbhTitle || '') !== title) {
      td.dataset.efbhTitle = title;
      if (title) td.title = title;
      else td.removeAttribute('title');
    }
  }
}

export const LINEUP_FLAGS_CSS = `
.players-table .table--cell.efbh-flag { display: flex !important; flex-direction: column !important; align-items: flex-start; justify-content: center; padding: 3px 5px; margin-left: -5px; line-height: 14px; border-radius: 4px; white-space: nowrap; }
.players-table .table--cell.efbh-flag::after { content: attr(data-efbh-flag); font-size: 9px; font-weight: 700; letter-spacing: .03em; text-transform: uppercase; line-height: 11px; }
.players-table .table--cell.efbh-flag-sit { background: #fff3d6; }
.players-table .table--cell.efbh-flag-sit::after { color: #a06100; }
.players-table .table--cell.efbh-flag-empty { background: #fde8e8; }
.players-table .table--cell.efbh-flag-empty::after { color: #c00; }
`;
