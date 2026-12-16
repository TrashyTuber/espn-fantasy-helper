// The user's settings from the options page (chrome.storage.sync), read by the model.
// No chrome calls happen on import, so the model and the Node tests can use this file;
// the content script calls loadSettings() once and watchSettings() for changes.

export const SETTINGS_KEY = 'efbh-settings';

/** Chance a player who rests on back-to-backs plays the second night. */
export const B2B_PLAYS = 0.5;

/** Live refresh choices, in seconds. */
export const REFRESH_CHOICES = [30, 60, 120, 300];

export const DEFAULTS = Object.freeze({
  /** normName(player) -> {name, pts?: number, chance?: number (0-1), b2b?: boolean} */
  overrides: {},
  /** Seconds between refreshes of live scores and today's rosters. */
  refreshSec: 30,
});

let current = { ...DEFAULTS };

export const normName = (s) =>
  String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]/g, '');

/** Settings now in force (defaults until loadSettings has run). */
export const settings = () => current;

/** Replaces the settings (used by loadSettings, the options page and tests). */
export function setSettings(s) {
  current = { ...DEFAULTS, ...(s || {}), overrides: { ...(s?.overrides || {}) } };
}

/** The user's override for a player, by name, or null. */
export function overrideFor(name) {
  return name ? current.overrides[normName(name)] || null : null;
}

/** Refresh interval for live data, in ms. */
export const refreshMs = () => Math.max(30, Number(current.refreshSec) || 30) * 1000;

export async function loadSettings() {
  try {
    const got = await chrome.storage.sync.get(SETTINGS_KEY);
    setSettings(got[SETTINGS_KEY]);
  } catch (err) {
    console.warn('[Fantasy Helper] settings unavailable, using defaults:', err);
  }
  return current;
}

/** Calls `onChange` after the settings change on the options page. */
export function watchSettings(onChange) {
  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'sync' || !changes[SETTINGS_KEY]) return;
      setSettings(changes[SETTINGS_KEY].newValue);
      onChange(current);
    });
  } catch {
    /* not in an extension (tests) */
  }
}
