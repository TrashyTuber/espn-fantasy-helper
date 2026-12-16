// Adds "N games" under each day in ESPN's own lineup date carousel.
// Idempotent: safe to call after every ESPN re-render.

const MONTHS = { Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11 };

/** "Dec 6" -> Date in whichever year puts it closest to today. */
export function parseCarouselDate(text, today = new Date()) {
  const m = /^([A-Z][a-z]{2})\s+(\d{1,2})$/.exec(text.trim());
  if (!m || !(m[1] in MONTHS)) return null;
  const y = today.getFullYear();
  let best = null;
  for (const year of [y - 1, y, y + 1]) {
    const d = new Date(year, MONTHS[m[1]], Number(m[2]));
    if (!best || Math.abs(d - today) < Math.abs(best - today)) best = d;
  }
  return best;
}

/**
 * @param {(date: Date) => {count: number, slots: number, score?: {mine: number, theirs: number}} | null} countFor
 *   `score` (the viewed team's points vs its opponent that day) is shown on a second line.
 */
export function decorateDayCarousel(countFor) {
  for (const day of document.querySelectorAll('.DateCarousel .custom--day')) {
    const dateEl = day.querySelector('.day--date');
    if (!dateEl) continue;
    const date = parseCarouselDate(dateEl.textContent);
    const info = date && countFor(date);

    let badge = day.querySelector(':scope > .efbh-day-games');
    if (!info) {
      badge?.remove();
      continue;
    }
    const g = info.games;
    const text = `${g.counted} game${g.counted === 1 ? '' : 's'}${g.sit ? ` +${g.sit}` : ''}${g.dtd.length ? ' *' : ''}`;
    const over = g.sit > 0;
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'efbh-day-games';
      day.appendChild(badge);
    }
    if (badge.textContent !== text) badge.textContent = text;
    // Only touch the DOM when something changed, so the MutationObserver
    // that calls us doesn't loop on our own writes.
    if (badge.classList.contains('efbh-over') !== over) badge.classList.toggle('efbh-over', over);
    const title = info.title;
    if (badge.title !== title) badge.title = title;

    let line = day.querySelector(':scope > .efbh-day-score');
    if (!info.score) {
      line?.remove();
      continue;
    }
    const { mine, theirs } = info.score;
    const fmt = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
    const scoreText = `${fmt(mine)}\u2013${fmt(theirs)}`;
    const result = mine > theirs ? 'efbh-ahead' : mine < theirs ? 'efbh-behind' : 'efbh-even';
    if (!line) {
      line = document.createElement('span');
      day.appendChild(line);
    }
    const lineClass = `efbh-day-score ${result}`;
    if (line.className !== lineClass) line.className = lineClass;
    if (line.textContent !== scoreText) line.textContent = scoreText;
    const lineTitle = `Your points vs your opponent's that day: ${fmt(mine)} to ${fmt(theirs)}`;
    if (line.title !== lineTitle) line.title = lineTitle;
  }
}

// ESPN fixes the carousel at 50px (day cells 42px) with overflow hidden. With our
// lines added it needs 76px. The height must be fixed, not auto: the weeks are floated
// slides, and weeks of different heights knock the floats out of line (blank carousel).
export const DAY_COUNTS_CSS = `
.scoring--period-lineups:has(.efbh-day-games), .DatePicker:has(.efbh-day-games) { height: 76px !important; }
.DatePicker:has(.efbh-day-games) :is(.DatePicker__wrapper, .DateCarousel, .DateCarousel__List,
  .DateCarousel__List > div, .Week, .Week__wrapper) { height: 76px !important; }
.DatePicker:has(.efbh-day-games) .custom--day { height: auto !important; padding-bottom: 4px; }
.DatePicker:has(.efbh-day-games) .DateCarousel .Arrow { align-self: center; }
.DateCarousel .custom--day .efbh-day-games {
  display: block; margin-top: 2px; font-size: 11px; line-height: 14px; font-weight: 400;
  color: #6c6d6f; white-space: nowrap;
}
.DateCarousel .custom--day .efbh-day-games.efbh-over { color: #d00; font-weight: 600; }
.DateCarousel .custom--day .efbh-day-score {
  display: block; font-size: 11px; line-height: 14px; font-weight: 600; white-space: nowrap;
  font-variant-numeric: tabular-nums; text-transform: none;
}
.DateCarousel .custom--day .efbh-day-score.efbh-ahead { color: #00875a; }
.DateCarousel .custom--day .efbh-day-score.efbh-behind { color: #d00; }
.DateCarousel .custom--day .efbh-day-score.efbh-even { color: #6c6d6f; }
`;
