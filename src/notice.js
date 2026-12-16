// "Data unavailable" notices: one slim line at the top of ESPN's main column, so a
// failure shows on the page instead of only in the console (spec: show a clear
// "data unavailable" state instead of wrong numbers). Each part of the extension reports
// under its own key; a later success under the same key clears it.

const problems = new Map(); // key -> message
let onChange = () => {};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Shows `message` until reportOk(key). The error goes to the console. */
export function reportProblem(key, message, err) {
  if (err) (isNetworkError(err) ? console.info : console.warn)('[Fantasy Helper]', `${message}:`, err);
  if (problems.get(key) === message) return;
  problems.set(key, message);
  onChange();
}

export function reportOk(key) {
  if (problems.delete(key)) onChange();
}

/** Drops every notice (a new page is loading). */
export function clearProblems() {
  if (!problems.size) return;
  problems.clear();
  onChange();
}

/** Called by the content script with its redraw function. */
export function onProblemsChange(fn) {
  onChange = fn;
}

/** The request never reached ESPN (offline, connection dropped, page leaving). */
const isNetworkError = (err) => err instanceof TypeError && /fetch/i.test(err.message);

/** A short reason for an error, for the notice. */
export function reasonOf(err) {
  if (err?.status === 401 || err?.status === 403) return 'ESPN refused the request (are you signed in?)';
  if (err?.status) return `ESPN returned an error (${err.status})`;
  if (isNetworkError(err)) return 'ESPN could not be reached';
  return err?.message || 'unexpected data from ESPN';
}

export function decorateNotice() {
  const column = document.querySelector('.page-container .layout__column--1') || document.querySelector('.page-container');
  let el = document.querySelector('.efbh-notice');
  if (!problems.size || !column) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement('div');
    el.className = 'efbh-notice';
    el.setAttribute('role', 'status');
  }
  if (el.parentElement !== column || column.firstElementChild !== el) column.prepend(el);
  const html =
    '<span class="efbh-notice-label">Fantasy Helper</span>' +
    [...problems.values()].map((m) => `<span class="efbh-notice-item">${esc(m)}</span>`).join('');
  if (el.dataset.efbh !== html) {
    el.dataset.efbh = html;
    el.innerHTML = html;
  }
}

export const NOTICE_CSS = `
.efbh-notice { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 0; margin: 0 0 12px; padding: 8px 12px; border-left: 3px solid #f2a20d; background: #fff8e6; font-size: 12px; line-height: 18px; color: #48494a; }
.efbh-notice-label { font-size: 10px; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: #6c6d6f; margin-right: 10px; }
.efbh-notice-item + .efbh-notice-item::before { content: "\\00b7"; margin: 0 8px; color: #a5a6a7; }
`;
