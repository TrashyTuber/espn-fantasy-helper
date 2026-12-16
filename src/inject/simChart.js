// FantasyCast / box score: a strip under the linescore with the simulation's result in
// words, and a chart of the final margin across all simulated weeks (a histogram: bars
// right of zero are weeks your team wins, left are weeks the opponent wins). Hovering a
// bar shows its range and share of weeks. The chart can be hidden; that choice is kept.

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const pct = (p) => (p < 0.005 ? '<1%' : p > 0.995 ? '>99%' : `${Math.round(p * 100)}%`);
const signed = (v) => (v > 0 ? `+${Math.round(v)}` : v < 0 ? `−${Math.round(-v)}` : '0');
const OPEN_KEY = 'efbh-sim-open';
const WIN = '#1a6fd0'; // your side (validated pair with LOSE: colour-blind safe; both labelled)
const LOSE = '#d9822b';

/** Plot geometry (SVG units; the SVG scales to the container width). */
const W = 720;
const H = 128;
const PAD = { l: 8, r: 8, t: 26, b: 28 };

function niceStep(raw) {
  const mag = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((x) => x >= raw);
}

function chartSvg(h, aName, bName) {
  const n = h.counts.length;
  const hi = h.lo + n * h.step;
  const max = Math.max(...h.counts);
  const pw = W - PAD.l - PAD.r;
  const ph = H - PAD.t - PAD.b;
  const x = (v) => PAD.l + ((v - h.lo) / (hi - h.lo)) * pw;
  const bw = pw / n;
  const base = PAD.t + ph;
  const bars = h.counts
    .map((c, i) => {
      const left = h.lo + i * h.step;
      const bh = max ? (c / max) * ph : 0;
      if (bh <= 0) return '';
      const x0 = x(left) + Math.min(1, bw * 0.1);
      const w = Math.max(1, bw - Math.min(2, bw * 0.2));
      const r = Math.min(2, w / 2, bh);
      const y = base - bh;
      // Rounded top, square base.
      return `<path data-bin="${i}" fill="${left >= 0 ? WIN : LOSE}" d="M${x0},${base}V${y + r}Q${x0},${y} ${x0 + r},${y}H${x0 + w - r}Q${x0 + w},${y} ${x0 + w},${y + r}V${base}Z"/>`;
    })
    .join('');
  const tickStep = niceStep((hi - h.lo) / 6);
  const ticks = [];
  for (let v = Math.ceil(h.lo / tickStep) * tickStep; v <= hi; v += tickStep) {
    ticks.push(`<text x="${x(v)}" y="${H - 10}" text-anchor="middle">${signed(v)}</text>`);
  }
  const zero = h.lo < 0 && hi > 0 ? `<line class="efbh-sim-zero" x1="${x(0)}" x2="${x(0)}" y1="${PAD.t - 6}" y2="${base}"/>` : '';
  const med = `<line class="efbh-sim-med" x1="${x(h.median)}" x2="${x(h.median)}" y1="${PAD.t - 6}" y2="${base}"/>`;
  return (
    `<svg class="efbh-sim-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(
      `Final margin across simulated weeks, ${aName} minus ${bName}`,
    )}">` +
    `<line class="efbh-sim-base" x1="${PAD.l}" x2="${W - PAD.r}" y1="${base}" y2="${base}"/>` +
    bars +
    zero +
    med +
    `<text class="efbh-sim-medlab" x="${x(h.median)}" y="${PAD.t - 10}" text-anchor="middle">median ${signed(h.median)}</text>` +
    `<g class="efbh-sim-ticks">${ticks.join('')}</g>` +
    `<rect class="efbh-sim-hit" x="${PAD.l}" y="${PAD.t - 6}" width="${pw}" height="${ph + 6}"/>` +
    `</svg>`
  );
}

/**
 * @param {object} d
 * @param {object | null} d.result   simulate() output, or null while it runs
 * @param {number[]} d.ids   [left, right] team ids on screen
 * @param {number | null} d.mine   the user's team id
 * @param {(id: number) => string} d.nameOf
 * @param {number} d.runs
 */
export function decorateSimChart(d) {
  const table = document.querySelector('.matchup-navigation > .efbh-day-tabs');
  let box = document.querySelector('.matchup-navigation > .efbh-sim');
  if (!table || d.ids.length !== 2) {
    box?.remove();
    return;
  }
  if (!box) {
    box = document.createElement('div');
    box.className = 'efbh-sim';
    box.innerHTML = '<div class="efbh-sim-body"></div><div class="efbh-sim-tip" hidden></div>';
    box.addEventListener('click', (e) => {
      if (!e.target.closest('.efbh-sim-toggle')) return;
      localStorage.setItem(OPEN_KEY, localStorage.getItem(OPEN_KEY) === '0' ? '1' : '0');
      box.dataset.efbh = ''; // force a redraw
      box._efbhDraw?.();
    });
    box.addEventListener('mousemove', (e) => hover(box, e));
    box.addEventListener('mouseleave', () => hover(box, null));
  }
  if (box.previousElementSibling !== table) table.insertAdjacentElement('afterend', box);

  // Your team on the right of zero; otherwise the right-hand team.
  const a = d.ids.includes(d.mine) ? d.mine : d.ids[1];
  const b = d.ids.find((id) => id !== a);
  const [aName, bName] = [d.nameOf(a), d.nameOf(b)];
  const draw = () => {
    const open = localStorage.getItem(OPEN_KEY) !== '0';
    const r = d.result;
    const h = r?.margin?.[a];
    let html;
    if (!h) {
      html = `<div class="efbh-sim-line"><span class="efbh-sim-label">Simulation</span><span class="efbh-sim-text">Simulating the rest of the week&hellip;</span></div>`;
    } else {
      const win = r.win[a];
      // The text speaks from the favourite's side; the chart keeps your team on the right.
      const favA = win >= 0.5;
      const s = favA ? 1 : -1;
      const [lo, hi] = favA ? [h.q10, h.q90] : [-h.q90, -h.q10];
      html =
        `<div class="efbh-sim-line"><span class="efbh-sim-label">Simulation</span>` +
        `<span class="efbh-sim-text" title="${d.runs.toLocaleString()} simulated weeks"><b>${esc(favA ? aName : bName)}</b> wins ${pct(favA ? win : 1 - win)} of simulated weeks` +
        ` &middot; median margin <b>${signed(s * h.median)}</b>` +
        ` &middot; 8 in 10 between ${signed(lo)} and ${signed(hi)}</span>` +
        `<button type="button" class="efbh-sim-toggle" aria-expanded="${open}">${open ? 'Hide chart' : 'Show chart'}</button></div>` +
        (open
          ? `<div class="efbh-sim-chart">` +
            `<div class="efbh-sim-keys"><span><i style="background:${LOSE}"></i>${esc(bName)} wins ${pct(1 - win)}</span>` +
            `<span class="efbh-sim-axis">Final margin (${esc(aName)} minus ${esc(bName)})</span>` +
            `<span><i style="background:${WIN}"></i>${esc(aName)} wins ${pct(win)}</span></div>` +
            chartSvg(h, aName, bName) +
            `<div class="efbh-sim-note">Includes rest days, day-to-day absences that can last several games, and a chance of injury in every game.</div>` +
            `</div>`
          : '');
    }
    const body = box.querySelector('.efbh-sim-body');
    if (box.dataset.efbh !== html) {
      box.dataset.efbh = html;
      body.innerHTML = html;
    }
    box._efbhHist = h ? { h, aName, bName, runs: d.runs } : null;
  };
  box._efbhDraw = draw;
  draw();
}

function hover(box, e) {
  const tip = box.querySelector('.efbh-sim-tip');
  const svg = box.querySelector('.efbh-sim-svg');
  const info = box._efbhHist;
  const clear = () => {
    tip.hidden = true;
    svg?.classList.remove('efbh-sim-hovering');
    svg?.querySelectorAll('.efbh-on').forEach((p) => p.classList.remove('efbh-on'));
  };
  if (!e || !svg || !info || !e.target.closest('.efbh-sim-svg')) return clear();
  const rect = svg.getBoundingClientRect();
  const sx = ((e.clientX - rect.left) / rect.width) * W;
  const { h, aName, bName, runs } = info;
  const n = h.counts.length;
  const i = Math.floor(((sx - PAD.l) / (W - PAD.l - PAD.r)) * n);
  if (i < 0 || i >= n) return clear();
  const lo = h.lo + i * h.step;
  const hi = lo + h.step;
  const who = lo >= 0 ? aName : bName;
  let range = lo >= 0 ? `${Math.round(lo)} to ${Math.round(hi)}` : `${Math.round(-hi)} to ${Math.round(-lo)}`;
  // The end bins also hold everything beyond them.
  if (i === 0 && hi <= 0) range = `${Math.round(-hi)} or more`;
  if (i === n - 1 && lo >= 0) range = `${Math.round(lo)} or more`;
  tip.textContent = `${who} by ${range}: ${((h.counts[i] / runs) * 100).toFixed(1)}% of weeks`;
  svg.classList.add('efbh-sim-hovering');
  svg.querySelectorAll('.efbh-on').forEach((p) => p.classList.remove('efbh-on'));
  svg.querySelector(`[data-bin="${i}"]`)?.classList.add('efbh-on');
  tip.hidden = false;
  const boxRect = box.getBoundingClientRect();
  const left = Math.min(boxRect.width - tip.offsetWidth, Math.max(0, e.clientX - boxRect.left - tip.offsetWidth / 2));
  tip.style.left = `${left}px`;
  tip.style.top = `${rect.top - boxRect.top + 2}px`;
}

export const SIM_CHART_CSS = `
.efbh-sim { position: relative; margin-top: 8px; border-top: 1px solid #f0f1f2; padding-top: 8px; font-variant-numeric: tabular-nums; }
.efbh-sim-line { display: flex; align-items: baseline; gap: 10px; font-size: 12px; line-height: 18px; color: #48494a; }
.efbh-sim-label { font-size: 10px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: #6c6d6f; flex: none; }
.efbh-sim-text { flex: 1 1 auto; min-width: 0; }
.efbh-sim-text b { color: #121213; font-weight: 700; }
.efbh-sim-toggle { all: unset; cursor: pointer; flex: none; font-size: 12px; font-weight: 600; color: #06c; }
.efbh-sim-toggle:hover { text-decoration: underline; }
.efbh-sim-chart { margin-top: 8px; }
.efbh-sim-keys { display: flex; justify-content: space-between; align-items: center; font-size: 12px; font-weight: 600; color: #121213; }
.efbh-sim-keys i { display: inline-block; width: 10px; height: 10px; border-radius: 2px; margin-right: 6px; vertical-align: -1px; }
.efbh-sim-keys .efbh-sim-axis { font-weight: 400; color: #8b8c8e; font-size: 11px; }
.efbh-sim-svg { display: block; width: 100%; height: auto; overflow: visible; }
.efbh-sim-svg path { transition: opacity .1s; }
.efbh-sim-svg.efbh-sim-hovering path:not(.efbh-on) { opacity: .35; }
.efbh-sim-base { stroke: #c9cacc; stroke-width: 1; }
.efbh-sim-zero { stroke: #6c6d6f; stroke-width: 1; stroke-dasharray: 3 3; }
.efbh-sim-med { stroke: #121213; stroke-width: 1.5; }
.efbh-sim-medlab { font-size: 11px; font-weight: 600; fill: #121213; }
.efbh-sim-ticks text { font-size: 11px; fill: #8b8c8e; }
.efbh-sim-hit { fill: transparent; }
.efbh-sim-note { font-size: 11px; color: #8b8c8e; margin-top: 2px; }
.efbh-sim-tip {
  position: absolute; pointer-events: none; background: #121213; color: #fff; font-size: 12px; line-height: 16px;
  padding: 4px 8px; border-radius: 4px; white-space: nowrap; z-index: 2;
}
`;
