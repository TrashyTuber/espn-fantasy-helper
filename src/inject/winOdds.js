// FantasyCast header: " · 92% to win" after each team's record, from the simulation.

const pct = (p) => (p < 0.005 ? '<1%' : p > 0.995 ? '>99%' : `${Math.round(p * 100)}%`);

/**
 * @param {number[] | null} probs   win chance for the left and right team, or null to clear
 * @param {number} runs
 */
export function decorateWinOdds(probs, runs) {
  const blocks = [...document.querySelectorAll('.team-names')].slice(0, 2);
  blocks.forEach((names, i) => {
    let tag = names.querySelector(':scope > .efbh-win-odds');
    if (!probs) {
      tag?.remove();
      return;
    }
    if (!tag) {
      tag = document.createElement('span');
      const rec = names.querySelector(':scope > .teamRecord');
      (rec || names.lastElementChild).insertAdjacentElement('afterend', tag);
    }
    const text = `${pct(probs[i])} to win`;
    const cls = `efbh-win-odds${probs[i] >= 0.5 ? ' efbh-fav' : ''}`;
    const title = `Chance of winning this matchup, from ${runs.toLocaleString()} simulated weeks`;
    if (tag.textContent !== text) tag.textContent = text;
    if (tag.className !== cls) tag.className = cls;
    if (tag.title !== title) tag.title = title;
  });
}

export const WIN_ODDS_CSS = `
.team-names .efbh-win-odds { font-size: 12px; color: #6c6d6f; line-height: 16px; }
.team-names .efbh-win-odds.efbh-fav { color: #00875a; font-weight: 600; }
`;
