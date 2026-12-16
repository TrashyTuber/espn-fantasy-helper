// Options page: player overrides and live refresh rate, saved to chrome.storage.sync.
import { SETTINGS_KEY, DEFAULTS, REFRESH_CHOICES, normName } from './settings.js';

const rowsEl = document.getElementById('rows');
const statusEl = document.getElementById('status');
const saveBtn = document.getElementById('save');
const refreshEl = document.getElementById('refresh');

const label = (s) => (s < 60 ? `Every ${s} seconds` : s === 60 ? 'Every minute' : `Every ${s / 60} minutes`);
refreshEl.innerHTML = REFRESH_CHOICES.map((s) => `<option value="${s}">${label(s)}${s === DEFAULTS.refreshSec ? ' (default)' : ''}</option>`).join('');

function setStatus(text, kind = '') {
  statusEl.textContent = text;
  statusEl.className = kind;
}

function showEmpty() {
  if (!rowsEl.querySelector('tr:not(.empty)')) {
    rowsEl.innerHTML = '<tr class="empty"><td colspan="5">No overrides yet</td></tr>';
  }
}

function addRow(o = {}) {
  rowsEl.querySelector('.empty')?.remove();
  const tr = document.createElement('tr');
  tr.innerHTML = `
    <td><input type="text" class="name" placeholder="e.g. Tyler Herro" autocomplete="off"></td>
    <td class="c"><input type="number" class="pts" min="0" max="150" step="0.5" placeholder="usual"></td>
    <td class="c"><input type="number" class="chance" min="0" max="100" step="5" placeholder="usual"></td>
    <td class="c"><input type="checkbox" class="b2b"></td>
    <td class="c"><button type="button" class="remove" title="Remove">&times;</button></td>`;
  tr.querySelector('.name').value = o.name || '';
  if (Number.isFinite(o.pts)) tr.querySelector('.pts').value = o.pts;
  if (Number.isFinite(o.chance)) tr.querySelector('.chance').value = Math.round(o.chance * 100);
  tr.querySelector('.b2b').checked = !!o.b2b;
  tr.querySelector('.remove').addEventListener('click', () => {
    tr.remove();
    showEmpty();
    dirty();
  });
  tr.addEventListener('input', dirty);
  rowsEl.appendChild(tr);
  return tr;
}

function dirty() {
  setStatus('Not saved yet');
}

/** Reads the form; returns {value} or {error, field}. */
function readForm() {
  const overrides = {};
  for (const tr of rowsEl.querySelectorAll('tr:not(.empty)')) {
    tr.querySelectorAll('.bad').forEach((x) => x.classList.remove('bad'));
    const nameEl = tr.querySelector('.name');
    const name = nameEl.value.trim().replace(/\s+/g, ' ');
    const num = (cls, lo, hi) => {
      const el = tr.querySelector(cls);
      if (el.value.trim() === '') return { v: undefined };
      const v = Number(el.value);
      return Number.isFinite(v) && v >= lo && v <= hi ? { v } : { bad: el };
    };
    const pts = num('.pts', 0, 150);
    const chance = num('.chance', 0, 100);
    const b2b = tr.querySelector('.b2b').checked;
    if (!name) {
      const blank = !b2b && [...tr.querySelectorAll('input[type=number]')].every((el) => el.value.trim() === '');
      if (blank) continue;
      return { error: 'Each override needs a player name', field: nameEl };
    }
    if (pts.bad) return { error: 'Points per game must be a number from 0 to 150', field: pts.bad };
    if (chance.bad) return { error: 'Play chance must be from 0 to 100', field: chance.bad };
    if (pts.v == null && chance.v == null && !b2b) return { error: `Nothing is set for ${name}`, field: nameEl };
    const key = normName(name);
    if (overrides[key]) return { error: `${name} is listed twice`, field: nameEl };
    overrides[key] = {
      name,
      ...(pts.v != null && { pts: pts.v }),
      ...(chance.v != null && { chance: chance.v / 100 }),
      ...(b2b && { b2b: true }),
    };
  }
  return { value: { overrides, refreshSec: Number(refreshEl.value) } };
}

async function save() {
  const r = readForm();
  if (r.error) {
    r.field?.classList.add('bad');
    r.field?.focus();
    setStatus(r.error, 'err');
    return;
  }
  saveBtn.disabled = true;
  try {
    await chrome.storage.sync.set({ [SETTINGS_KEY]: r.value });
    const n = Object.keys(r.value.overrides).length;
    setStatus(`Saved: ${n} override${n === 1 ? '' : 's'}`, 'ok');
  } catch (err) {
    setStatus(`Could not save: ${err.message}`, 'err');
  } finally {
    saveBtn.disabled = false;
  }
}

async function load() {
  const got = (await chrome.storage.sync.get(SETTINGS_KEY))[SETTINGS_KEY] || {};
  const s = { ...DEFAULTS, ...got };
  rowsEl.innerHTML = '';
  Object.values(s.overrides || {})
    .sort((a, b) => a.name.localeCompare(b.name))
    .forEach((o) => addRow(o));
  showEmpty();
  refreshEl.value = String(REFRESH_CHOICES.includes(s.refreshSec) ? s.refreshSec : DEFAULTS.refreshSec);
  setStatus('');
}

document.getElementById('add').addEventListener('click', () => addRow().querySelector('.name').focus());
refreshEl.addEventListener('change', dirty);
saveBtn.addEventListener('click', save);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && e.target.matches('input')) save();
});
load();
