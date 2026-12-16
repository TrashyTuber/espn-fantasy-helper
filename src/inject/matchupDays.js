// Upgrades ESPN's per-day points table on the matchup (box score) page:
// - each day header switches ESPN's own "View" dropdown to that day
// - the selected day is highlighted
// - the higher score each day is bold green
// - under each score: how many of that team's players have a game that day

import { gamesExplained } from '../league.js';
import { parseCarouselDate } from './dayCounts.js';

const MONTH_DAY = /^[A-Z][a-z]{2} \d{1,2}$/;

const formatPts = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** Find ESPN's daily table: a table whose first row is all "Mon D" cells. */
function findDailyTable() {
  for (const table of document.querySelectorAll('table.Table')) {
    const first = table.querySelector('tbody tr');
    const cells = first ? [...first.children] : [];
    if (cells.length >= 2 && cells.every((td) => MONTH_DAY.test(td.textContent.trim()))) return table;
  }
  return null;
}

function viewSelect() {
  for (const sel of document.querySelectorAll('select.dropdown__select')) {
    if ([...sel.options].some((o) => o.value === 'total')) return sel;
  }
  return null;
}

/** Change ESPN's React-controlled <select> the way a user would. */
function chooseView(sel, value) {
  const setter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set;
  setter.call(sel, String(value));
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}

/** Team names in ESPN's daily points table, top to bottom (empty until it renders). */
export function dailyTableTeamNames() {
  const table = findDailyTable();
  return table ? rowTeamNames(table) : [];
}

/** Team names in the daily table's fixed-left column, top to bottom. */
function rowTeamNames(table) {
  const wrapper = table.closest('.ResponsiveTable') || table.closest('.Table__ScrollerWrapper')?.parentElement;
  const left = wrapper?.querySelector('table.Table--fixed-left');
  if (!left) return [];
  return [...left.querySelectorAll('tbody tr')].slice(1).map((tr) => tr.textContent.trim());
}

/**
 * @param {object} d
 * @param {(date: Date) => number} d.periodOf            calendar date -> scoring period
 * @param {(rowName: string) => number | null} d.teamOf  row label -> teamId
 * @param {(teamId: number, sp: number) => {count: number, slots: number} | null} d.gamesOn
 * @param {(teamId: number, sp: number) => number | null} d.pointsOn  API points; ESPN's own
 *   cells repeat the selected day's numbers into the next column, so the API value wins.
 */
export function decorateMatchupDays(d) {
  const table = findDailyTable();
  const sel = viewSelect();
  if (!table) return;
  const rows = [...table.querySelectorAll('tbody tr')];
  const header = rows[0];
  const teamRows = rows.slice(1);
  const teamIds = rowTeamNames(table).map(d.teamOf);
  const selected = sel?.value;

  [...header.children].forEach((td, col) => {
    const date = parseCarouselDate(td.textContent.trim());
    if (!date) return;
    const sp = d.periodOf(date);

    // Day header -> switches ESPN's View dropdown.
    if (sel && td.dataset.efbhSp !== String(sp)) {
      td.dataset.efbhSp = String(sp);
      td.classList.add('efbh-day-tab');
      td.title = 'Show this day';
      td.onclick = () => chooseView(sel, sp);
    }
    const isSel = String(sp) === selected;
    if (td.classList.contains('efbh-selected') !== isSel) td.classList.toggle('efbh-selected', isSel);

    // Winner of the day, and games per team.
    const cells = teamRows.map((tr) => tr.children[col]).filter(Boolean);
    const pts = cells.map((c, i) => {
      const box = c.querySelector('.table--cell');
      const text = box?.firstChild;
      const api = teamIds[i] != null ? d.pointsOn(teamIds[i], sp) : null;
      if (api != null && text?.nodeType === Node.TEXT_NODE) {
        const shown = formatPts(api);
        if (text.nodeValue !== shown) text.nodeValue = shown;
        if (box.title !== `${shown} points`) box.title = `${shown} points`;
        return api;
      }
      return Number(text?.textContent ?? NaN);
    });
    const max = Math.max(...pts);
    const decided = pts.some((p) => p > 0) && pts.filter((p) => p === max).length === 1;

    cells.forEach((cell, i) => {
      const box = cell.querySelector('.table--cell');
      if (!box) return;
      const win = decided && pts[i] === max;
      if (box.classList.contains('efbh-win') !== win) box.classList.toggle('efbh-win', win);
      if (cell.classList.contains('efbh-selected') !== isSel) cell.classList.toggle('efbh-selected', isSel);

      const info = teamIds[i] != null ? d.gamesOn(teamIds[i], sp) : null;
      let sub = box.querySelector(':scope > .efbh-games');
      if (!info) {
        sub?.remove();
        return;
      }
      const text = `${info.counted} gms${info.sit ? ` +${info.sit}` : ''}`;
      if (!sub) {
        sub = document.createElement('span');
        sub.className = 'efbh-games';
        box.appendChild(sub);
      }
      if (sub.textContent !== text) sub.textContent = text;
      const over = info.sit > 0;
      if (sub.classList.contains('efbh-over') !== over) sub.classList.toggle('efbh-over', over);
      const title = gamesExplained(info);
      if (sub.title !== title) sub.title = title;
    });
  });
}

export const MATCHUP_DAYS_CSS = `
td.efbh-day-tab { cursor: pointer; }
td.efbh-day-tab:hover .table--cell { color: #06c; }
td.efbh-day-tab.efbh-selected { box-shadow: inset 0 -3px 0 #06c; }
td.efbh-day-tab.efbh-selected .table--cell { color: #06c; font-weight: 700; }
td.efbh-selected { background: #f5f8fc; }
.table--cell.efbh-win { color: #00875a; font-weight: 700; }
.table--cell .efbh-games {
  display: block; font-size: 11px; line-height: 13px; font-weight: 400; color: #6c6d6f;
}
.table--cell .efbh-games.efbh-over { color: #d00; font-weight: 600; }
`;
