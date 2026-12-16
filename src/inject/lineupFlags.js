// Flags in the slot column of ESPN's lineup table (team page), for the day being viewed:
// amber "has game" on a bench player whose team plays, red "no game" / "out" on a starter
// who won't score. Drawn on the slot cell with a class, a thin coloured edge and a small
// caption placed under the slot name (absolutely, so ESPN's text doesn't move).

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
    const want = { sit: f?.kind === 'sit', empty: f?.kind === 'empty' };
    if (td.classList.contains('efbh-flag-sit') !== want.sit) td.classList.toggle('efbh-flag-sit', want.sit);
    if (td.classList.contains('efbh-flag-empty') !== want.empty) td.classList.toggle('efbh-flag-empty', want.empty);
    if ((td.dataset.efbhFlag || '') !== (f?.label || '')) {
      if (f) td.dataset.efbhFlag = f.label;
      else delete td.dataset.efbhFlag;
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
.players-table td.efbh-flag-sit, .players-table td.efbh-flag-empty { position: relative; }
.players-table td.efbh-flag-sit { box-shadow: inset 3px 0 0 #f2a20d; }
.players-table td.efbh-flag-empty { box-shadow: inset 3px 0 0 #d00; }
.players-table td.efbh-flag-sit::after, .players-table td.efbh-flag-empty::after {
  content: attr(data-efbh-flag); position: absolute; left: 6px; bottom: 2px; text-align: left;
  font-size: 9px; line-height: 10px; font-weight: 700; letter-spacing: .03em; text-transform: uppercase;
  white-space: nowrap; pointer-events: none;
}
.players-table td.efbh-flag-sit::after { color: #a06100; }
.players-table td.efbh-flag-empty::after { color: #c00; }
`;
