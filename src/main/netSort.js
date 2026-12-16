// Runs in ESPN's own page (manifest "world": "MAIN"), because only there can it see the
// requests ESPN's player table makes. Inert until the content script turns the Net sort
// on (pages/freeAgents.js). While on, each free-agent page request ESPN sends is changed
// to ask for the right 50 players in Net order (filterIds = ranked ids for that page),
// the response is put back in that order, and the player count ESPN reads for its
// pagination is the length of the ranked list. ESPN then draws the table as usual.
//
// Talks to the content script with DOM events (the two worlds share the document):
//   efbh-netsort         in:  detail = JSON {on, rows: [{id, slots, waivers}]}, best first
//   efbh-netsort-loaded  out: a player-table request finished (served or passed through)

(() => {
  if (window.__efbhNetSort) return;
  window.__efbhNetSort = true;

  let state = null;
  document.addEventListener('efbh-netsort', (e) => {
    try {
      state = JSON.parse(e.detail);
    } catch {
      state = null;
    }
  });

  const PLAYERS = /\/apis\/v3\/games\/fba\/.*view=kona_player_info/;
  const COUNT = 'x-fantasy-filter-player-count';
  const proto = XMLHttpRequest.prototype;
  const open = proto.open;
  const setHeader = proto.setRequestHeader;
  const textGetter = Object.getOwnPropertyDescriptor(proto, 'responseText').get;
  const responseGetter = Object.getOwnPropertyDescriptor(proto, 'response').get;
  const getHeader = proto.getResponseHeader;
  const getAllHeaders = proto.getAllResponseHeaders;

  proto.open = function (method, url) {
    this.__efbhUrl = String(url);
    if (PLAYERS.test(this.__efbhUrl) && !this.__efbhListening) {
      this.__efbhListening = true;
      this.addEventListener('loadend', () => document.dispatchEvent(new CustomEvent('efbh-netsort-loaded')));
    }
    return open.apply(this, arguments);
  };

  proto.setRequestHeader = function (name, value) {
    if (state?.on && /^x-fantasy-filter$/i.test(name) && PLAYERS.test(this.__efbhUrl || '')) {
      const plan = rewrite(value);
      if (plan) {
        serve(this, plan);
        return setHeader.call(this, name, plan.header);
      }
    }
    return setHeader.call(this, name, value);
  };

  /** The free-agent list request, re-aimed at one page of the Net ranking; null = leave it. */
  function rewrite(value) {
    let filter;
    try {
      filter = JSON.parse(value);
    } catch {
      return null;
    }
    const p = filter?.players;
    if (!p || p.filterIds || p.filterName) return null; // name search, player cards: leave alone
    const status = p.filterStatus?.value || [];
    if (!status.length || status.some((s) => s !== 'FREEAGENT' && s !== 'WAIVERS')) return null;
    const slots = p.filterSlotIds?.value;
    const list = state.rows.filter(
      (r) =>
        status.includes(r.waivers ? 'WAIVERS' : 'FREEAGENT') &&
        (!slots || r.slots.some((s) => slots.includes(s))),
    );
    const offset = p.offset || 0;
    const ids = list.slice(offset, offset + (p.limit || 50)).map((r) => r.id);
    p.filterIds = { value: ids.length ? ids : [-1] };
    p.offset = 0;
    p.limit = Math.max(1, ids.length);
    return { header: JSON.stringify(filter), ids, total: list.length };
  }

  /** Put the response in Net order and report the ranked list's length as the count. */
  function serve(xhr, plan) {
    let body = null;
    const text = () => {
      if (body != null) return body;
      const raw = textGetter.call(xhr);
      try {
        const json = JSON.parse(raw);
        const rank = new Map(plan.ids.map((id, i) => [id, i]));
        json.players?.sort((a, b) => (rank.get(a.id) ?? 1e9) - (rank.get(b.id) ?? 1e9));
        body = JSON.stringify(json);
      } catch {
        body = raw;
      }
      return body;
    };
    const done = () => xhr.readyState === 4 && xhr.status === 200;
    Object.defineProperty(xhr, 'responseText', { get: () => (done() ? text() : textGetter.call(xhr)) });
    Object.defineProperty(xhr, 'response', {
      get: () => {
        if (!done()) return responseGetter.call(xhr);
        if (xhr.responseType === 'json') return JSON.parse(text());
        return xhr.responseType === '' || xhr.responseType === 'text' ? text() : responseGetter.call(xhr);
      },
    });
    xhr.getResponseHeader = (name) =>
      String(name).toLowerCase() === COUNT ? String(plan.total) : getHeader.call(xhr, name);
    xhr.getAllResponseHeaders = () => {
      const all = getAllHeaders.call(xhr) || '';
      return all.replace(new RegExp(`^${COUNT}:.*$`, 'im'), `${COUNT}: ${plan.total}`);
    };
  }
})();
