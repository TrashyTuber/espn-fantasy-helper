// Router: picks the page module for the current ESPN URL, loads its data, and
// re-applies its additions to ESPN's DOM after every ESPN re-render.
// The player card popup is handled on every league page, alongside the page module.
import { parsePageUrl } from './league.js';
import * as teamPage from './pages/team.js';
import * as matchupPage from './pages/matchup.js';
import * as fantasycast from './pages/fantasycast.js';
import * as scoreboard from './pages/scoreboard.js';
import * as playerCard from './pages/playerCard.js';
import * as freeAgents from './pages/freeAgents.js';
import * as standings from './pages/standings.js';
import { loadSettings, watchSettings } from './settings.js';
import { decorateNotice, reportProblem, reportOk, clearProblems, onProblemsChange, reasonOf, NOTICE_CSS } from './notice.js';

const LOG = '[Fantasy Helper]';
const PAGES = [teamPage, matchupPage, fantasycast, scoreboard, freeAgents, standings];

// Our stylesheet goes at the end of <body>, after the styles ESPN keeps adding to
// <head>, so ours win when specificity ties. Re-appended if ESPN moves things around.
function injectCss() {
  let style = document.getElementById('efbh-style');
  if (!style) {
    style = document.createElement('style');
    style.id = 'efbh-style';
    style.textContent = [...new Set([...PAGES, playerCard].map((p) => p.css)), NOTICE_CSS].join('\n');
  }
  if (style.parentNode !== document.body || style.nextElementSibling) document.body.appendChild(style);
}

let state = { key: null, decorate: null };
let card = { key: null, decorate: null };
let scheduled = false;

function run() {
  scheduled = false;
  injectCss();
  decorateNotice();
  for (const d of [state.decorate, card.decorate]) {
    try {
      d?.();
    } catch (err) {
      console.warn(LOG, 'decorate failed:', err);
    }
  }
}

function schedule() {
  if (!scheduled) {
    scheduled = true;
    requestAnimationFrame(run);
  }
}

// ESPN re-renders its React tree often (day changes, live scores, popups);
// re-apply our additions after each burst of DOM changes.
const observer = new MutationObserver(() => {
  if (state.decorate || card.decorate || document.querySelector('.efbh-notice')) schedule();
});
onProblemsChange(schedule);

async function onRoute() {
  const page = parsePageUrl(location.href);
  if (!page.leagueId) {
    state = { key: null, decorate: null };
    card = { key: null, decorate: null };
    observer.disconnect();
    return;
  }
  injectCss();
  // src: ESPN fills in player headshots (how the popup's player is identified) after render.
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['src'],
  });

  const cardKey = playerCard.keyOf(page);
  if (card.key !== cardKey) card = { key: cardKey, decorate: playerCard.create(page, schedule) };

  const mod = PAGES.find((p) => p.matches(page));
  if (!mod) {
    state = { key: null, decorate: null };
    schedule();
    return;
  }
  const key = mod.keyOf(page);
  if (key === state.key) return;
  clearProblems();
  // Keep the previous additions until the new data arrives.
  state = { key, decorate: state.decorate };
  try {
    const decorate = await mod.load(page, schedule);
    if (state.key !== key) return;
    state.decorate = decorate;
    reportOk('page');
    schedule();
  } catch (err) {
    // Show nothing rather than wrong numbers, and say so on the page.
    if (state.key !== key) return;
    state.decorate = null;
    reportProblem('page', `Data unavailable: ${reasonOf(err)}. Its additions to this page are off; reload to try again`, err);
    schedule();
  }
}

// ESPN is a single-page app; content scripts can't see its pushState calls.
let lastHref = '';
function checkUrl() {
  if (location.href !== lastHref) {
    lastHref = location.href;
    onRoute();
  }
}
window.addEventListener('popstate', checkUrl);

// Settings changed on the options page: load the page's data again with them.
watchSettings(() => {
  state.key = null;
  card.key = null;
  onRoute();
});

loadSettings().then(() => {
  setInterval(checkUrl, 1000);
  checkUrl();
});
