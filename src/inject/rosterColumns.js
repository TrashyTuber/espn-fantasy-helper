// Adds extra columns to ESPN's player tables (team page roster, matchup box scores),
// appended after ESPN's own columns in the fixed-left table. Appending at the end
// keeps React's own nodes untouched, so ESPN's re-renders still work.

/**
 * @typedef {object} Column
 * @property {string} key       unique class suffix
 * @property {string} group     text for the top header row
 * @property {string} label     column header
 * @property {string} title     header tooltip
 * @property {(playerName: string) => string | null} cell  inner HTML (already escaped) or null for "--"
 * @property {(playerNames: string[]) => string | null} [total]  inner HTML for ESPN's TOTALS row,
 *   given the players listed above it
 */

const TOTALS_CLASSES = 'total-col tc fw-medium bg-clr-gray-08';

function setCell(td, className, html) {
  if (td.className !== className) td.className = className;
  // Compare against what we last wrote, not innerHTML (the browser re-serializes it).
  if (td.dataset.efbh !== html) {
    td.dataset.efbh = html;
    td.innerHTML = html;
  }
}

/** @param {Column[]} columns */
export function decorateRosterColumns(columns) {
  for (const table of document.querySelectorAll('.players-table table.Table--fixed-left')) {
    const [topRow, subRow] = table.querySelectorAll('thead tr');
    // Neighbouring columns with the same group share one spanning top header.
    let groupTh = null;
    columns.forEach((col, i) => {
      const cls = `efbh-col-${col.key}`;
      if (i > 0 && columns[i - 1].group === col.group && groupTh) {
        groupTh.colSpan += 1;
      } else if (topRow) {
        groupTh = topRow.querySelector(`.${cls}`);
        if (!groupTh) {
          groupTh = document.createElement('th');
          groupTh.className = `tc bg-clr-white Table__TH efbh-col ${cls}`;
          groupTh.textContent = col.group;
          topRow.appendChild(groupTh);
        }
        groupTh.colSpan = 1;
      }
      if (subRow && !subRow.querySelector(`.${cls}`)) {
        const th = document.createElement('th');
        th.className = `Table__TH efbh-col ${cls}`;
        th.scope = 'col';
        th.innerHTML = `<div class="table--cell header" title="${col.title}"><span>${col.label}</span></div>`;
        subRow.appendChild(th);
      }

      let above = []; // player names since the last TOTALS row (one roster section)
      for (const tr of table.querySelectorAll('tbody tr')) {
        let td = tr.querySelector(`:scope > td.${cls}`);
        if (!td) {
          td = document.createElement('td');
          tr.appendChild(td);
        }
        const name = tr.querySelector('.player__column[title]')?.getAttribute('title');
        const isTotals = !name && !!tr.querySelector('.total-col');
        if (isTotals) {
          const inner = col.total?.(above) ?? '';
          setCell(td, `${TOTALS_CLASSES} Table__TD efbh-col ${cls}`, `<div class="table--cell">${inner}</div>`);
          above = [];
          continue;
        }
        if (name) above.push(name);
        const inner = name ? col.cell(name) : null;
        setCell(
          td,
          `Table__TD efbh-col ${cls}`,
          `<div class="table--cell">${inner ?? '<span class="efbh-muted">--</span>'}</div>`,
        );
      }
    });
  }
}

export const ROSTER_COLUMNS_CSS = `
.players-table .efbh-col { text-align: center; width: 60px; min-width: 60px; }
.players-table td.efbh-col .table--cell { justify-content: center; text-align: center; }
.players-table td.efbh-col b { font-weight: 600; color: #000; }
.players-table .efbh-col .efbh-muted { color: #6c6d6f; }
`;
