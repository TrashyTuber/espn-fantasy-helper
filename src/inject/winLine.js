// FantasyCast: win probability across the matchup week, under the simulation strip.
// Monday to Sunday across. Your team (else the right-hand team) is favoured above the
// middle line, the opponent below; the further from the middle, the surer (100% at top
// and bottom). Above the line the area is blue, below orange. All numbers are the
// favourite's chance, named. Hovering shows the odds at that moment. Hidden together
// with the margin chart.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const fav = (p) => Math.max(p, 1 - p); // the favourite's chance
const pct = (p) => (p < 0.005 ? '<1%' : p > 0.995 ? '>99%' : `${Math.round(p * 100)}%`);
const OPEN_KEY = 'efbh-sim-open'; // shared with the margin chart's Hide/Show
const WIN = '#1a6fd0';
const LOSE = '#d9822b';

const W = 720;
const H = 132;
const PAD = { l: 34, r: 44, t: 10, b: 22 };
const PW = W - PAD.l - PAD.r;
const PH = H - PAD.t - PAD.b;
const yOf = (p) => PAD.t + (1 - p) * PH;
const MID = yOf(0.5);

const DAY = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const WHEN = new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

function svg(d, a, aName, bName) {
  const span = d.weekEnd - d.weekStart;
  const x = (t) => PAD.l + ((Math.min(Math.max(t, d.weekStart), d.weekEnd) - d.weekStart) / span) * PW;
  const pts = d.points.map((p) => [x(p.t), yOf(p.w[a] ?? 0.5)]);
  const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
  const area =
    pts.length > 1
      ? `${line}L${pts[pts.length - 1][0].toFixed(1)},${MID}L${pts[0][0].toFixed(1)},${MID}Z`
      : '';
  const days = d.dayStarts
    .map(({ t }, i) => {
      const x0 = x(t);
      const x1 = x(d.dayStarts[i + 1]?.t ?? d.weekEnd);
      return (
        (i ? `<line class="efbh-wp-day" x1="${x0}" x2="${x0}" y1="${PAD.t}" y2="${PAD.t + PH}"/>` : '') +
        `<text class="efbh-wp-tick" x="${(x0 + x1) / 2}" y="${H - 6}" text-anchor="middle">${DAY.format(t)}</text>`
      );
    })
    .join('');
  const now = Date.now();
  const nowLine =
    now > d.weekStart && now < d.weekEnd
      ? `<rect class="efbh-wp-future" x="${x(now)}" y="${PAD.t}" width="${W - PAD.r - x(now)}" height="${PH}"/>`
      : '';
  const last = d.points[d.points.length - 1];
  const end = last
    ? `<circle cx="${pts[pts.length - 1][0]}" cy="${pts[pts.length - 1][1]}" r="3.5" fill="${last.w[a] >= 0.5 ? WIN : LOSE}" stroke="#fff" stroke-width="1.5"/>` +
      `<text class="efbh-wp-end" x="${pts[pts.length - 1][0] + 7}" y="${pts[pts.length - 1][1] + 4}">${pct(fav(last.w[a]))}</text>`
    : '';
  return (
    `<svg class="efbh-wp-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(
      `${aName}'s chance to win over the week`,
    )}">` +
    `<defs><clipPath id="efbh-wp-up"><rect x="0" y="0" width="${W}" height="${MID}"/></clipPath>` +
    `<clipPath id="efbh-wp-dn"><rect x="0" y="${MID}" width="${W}" height="${H - MID}"/></clipPath></defs>` +
    nowLine +
    `<line class="efbh-wp-grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${yOf(1)}" y2="${yOf(1)}"/>` +
    `<line class="efbh-wp-grid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${yOf(0)}" y2="${yOf(0)}"/>` +
    days +
    `<line class="efbh-wp-mid" x1="${PAD.l}" x2="${W - PAD.r}" y1="${MID}" y2="${MID}"/>` +
    `<text class="efbh-wp-tick" x="${PAD.l - 6}" y="${yOf(1) + 4}" text-anchor="end">100%</text>` +
    `<text class="efbh-wp-tick" x="${PAD.l - 6}" y="${MID + 4}" text-anchor="end">50%</text>` +
    `<text class="efbh-wp-tick" x="${PAD.l - 6}" y="${yOf(0) + 4}" text-anchor="end">100%</text>` +
    `<text class="efbh-wp-team" x="${PAD.l + 6}" y="${yOf(1) + 13}">${esc(aName)} favoured</text>` +
    `<text class="efbh-wp-team" x="${PAD.l + 6}" y="${yOf(0) - 5}">${esc(bName)} favoured</text>` +
    (area
      ? `<path d="${area}" fill="${WIN}" fill-opacity=".14" clip-path="url(#efbh-wp-up)"/>` +
        `<path d="${area}" fill="${LOSE}" fill-opacity=".16" clip-path="url(#efbh-wp-dn)"/>`
      : '') +
    `<path d="${line}" class="efbh-wp-line" stroke="${WIN}" clip-path="url(#efbh-wp-up)"/>` +
    `<path d="${line}" class="efbh-wp-line" stroke="${LOSE}" clip-path="url(#efbh-wp-dn)"/>` +
    end +
    `<line class="efbh-wp-cross" x1="0" x2="0" y1="${PAD.t}" y2="${PAD.t + PH}" visibility="hidden"/>` +
    `<circle class="efbh-wp-dot" r="4" visibility="hidden"/>` +
    `<rect class="efbh-wp-hit" x="${PAD.l}" y="${PAD.t}" width="${PW}" height="${PH}"/>` +
    `</svg>`
  );
}

/**
 * @param {object} d
 * @param {number[]} d.ids   [left, right] team ids on screen
 * @param {number | null} d.mine
 * @param {(id: number) => string} d.nameOf
 * @param {{t: number, w: object, kind: string, k?: number}[]} d.points
 * @param {number} d.weekStart
 * @param {number} d.weekEnd
 * @param {{sp: number, t: number}[]} d.dayStarts
 */
export function decorateWinLine(d) {
  const sim = document.querySelector('.matchup-navigation > .efbh-sim');
  let box = document.querySelector('.matchup-navigation > .efbh-wp');
  if (!sim || d.ids.length !== 2 || localStorage.getItem(OPEN_KEY) === '0') {
    box?.remove();
    return;
  }
  if (!box) {
    box = document.createElement('div');
    box.className = 'efbh-wp';
    box.innerHTML = '<div class="efbh-wp-body"></div><div class="efbh-sim-tip efbh-wp-tip" hidden></div>';
    box.addEventListener('mousemove', (e) => hover(box, e));
    box.addEventListener('mouseleave', () => hover(box, null));
  }
  if (box.previousElementSibling !== sim) sim.insertAdjacentElement('afterend', box);

  const a = d.ids.includes(d.mine) ? d.mine : d.ids[1];
  const b = d.ids.find((id) => id !== a);
  const [aName, bName] = [d.nameOf(a), d.nameOf(b)];
  const first = d.points.find((p) => p.kind === 'day' && p.k === -1);
  const last = d.points[d.points.length - 1];
  const favName = (p) => esc(p.w[a] >= 0.5 ? aName : bName);
  const summary = !d.points.length
    ? 'Replaying the week so far&hellip;'
    : `<b>${favName(last)}</b> favoured, ${pct(fav(last.w[a]))} now` +
      (first && first !== last
        ? (first.w[a] >= 0.5) === (last.w[a] >= 0.5)
          ? ` &middot; ${pct(fav(first.w[a]))} at the start of the week`
          : ` &middot; ${favName(first)} was favoured at the start of the week (${pct(fav(first.w[a]))})`
        : '') +
      (d.points.some((p) => p.kind === 'live') ? '' : ' &middot; live updates while this page is open');
  const html =
    `<div class="efbh-sim-line"><span class="efbh-sim-label">Win probability</span><span class="efbh-sim-text">${summary}</span></div>` +
    (d.points.length ? svg(d, a, aName, bName) : '');
  const body = box.querySelector('.efbh-wp-body');
  if (box.dataset.efbh !== html) {
    box.dataset.efbh = html;
    body.innerHTML = html;
    box.querySelector('.efbh-wp-tip').hidden = true; // its point may be gone
  }
  box._efbh = { ...d, a, aName, bName };
}

function hover(box, e) {
  const tip = box.querySelector('.efbh-wp-tip');
  const el = box.querySelector('.efbh-wp-svg');
  const info = box._efbh;
  const cross = el?.querySelector('.efbh-wp-cross');
  const dot = el?.querySelector('.efbh-wp-dot');
  const clear = () => {
    tip.hidden = true;
    cross?.setAttribute('visibility', 'hidden');
    dot?.setAttribute('visibility', 'hidden');
  };
  if (!e || !el || !info?.points.length || !e.target.closest('.efbh-wp-svg')) return clear();
  const rect = el.getBoundingClientRect();
  const sx = ((e.clientX - rect.left) / rect.width) * W;
  if (sx < PAD.l || sx > W - PAD.r) return clear();
  const span = info.weekEnd - info.weekStart;
  const t = info.weekStart + ((sx - PAD.l) / PW) * span;
  // Nearest point at or before the cursor (the odds as they stood then).
  let p = info.points[0];
  for (const q of info.points) if (q.t <= t) p = q;
  const px = PAD.l + ((p.t - info.weekStart) / span) * PW;
  const py = yOf(p.w[info.a] ?? 0.5);
  cross.setAttribute('x1', px);
  cross.setAttribute('x2', px);
  cross.setAttribute('visibility', 'visible');
  dot.setAttribute('cx', px);
  dot.setAttribute('cy', py);
  dot.setAttribute('fill', p.w[info.a] >= 0.5 ? WIN : LOSE);
  dot.setAttribute('visibility', 'visible');
  const when =
    p.kind === 'day'
      ? p.k < 0
        ? 'Start of week'
        : p.t >= info.weekEnd
          ? 'Final'
          : `End of ${DAY.format(p.t - 1)}`
      : WHEN.format(p.t);
  const pa = p.w[info.a] ?? 0.5;
  tip.textContent = `${when} · ${pa >= 0.5 ? info.aName : info.bName} ${pct(fav(pa))}`;
  tip.hidden = false;
  const boxRect = box.getBoundingClientRect();
  const scale = rect.width / W;
  const left = Math.min(boxRect.width - tip.offsetWidth, Math.max(0, rect.left - boxRect.left + px * scale - tip.offsetWidth / 2));
  tip.style.left = `${left}px`;
  tip.style.top = `${rect.top - boxRect.top + py * scale - 30}px`;
}

export const WIN_LINE_CSS = `
.efbh-wp { position: relative; margin-top: 10px; font-variant-numeric: tabular-nums; }
.efbh-wp-svg { display: block; width: 100%; height: auto; margin-top: 6px; overflow: visible; }
.efbh-wp-grid { stroke: #f0f1f2; stroke-width: 1; }
.efbh-wp-day { stroke: #f0f1f2; stroke-width: 1; }
.efbh-wp-mid { stroke: #c9cacc; stroke-width: 1; stroke-dasharray: 3 3; }
.efbh-wp-future { fill: #f8f9fa; }
.efbh-wp-tick { font-size: 11px; fill: #8b8c8e; }
.efbh-wp-team { font-size: 10px; fill: #a5a6a7; }
.efbh-wp-line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
.efbh-wp-end { font-size: 12px; font-weight: 700; fill: #121213; }
.efbh-wp-cross { stroke: #6c6d6f; stroke-width: 1; }
.efbh-wp-dot { stroke: #fff; stroke-width: 1.5; }
.efbh-wp-hit { fill: transparent; }
`;
