// Expected return dates from ESPN's NBA injury report, as scoring periods. Set once per
// page load (loadLeague); read by the model, so a player listed out who is expected back
// during the week counts from that day (spec: 0 before, 0.45 on the day, 0.75 after).

let returns = new Map(); // player id -> scoring period of his expected return

/** @param {Map<number, number>} m  player id -> return scoring period */
export function setReturns(m) {
  returns = m;
}

export const returnSpOf = (id) => returns.get(id) ?? null;

/** player id -> return scoring period, from ESPN's injuries JSON. */
export function indexReturns(json, periodOf) {
  const m = new Map();
  for (const team of json?.injuries || []) {
    for (const inj of team.injuries || []) {
      const id = Number(inj.athlete?.links?.[0]?.href?.match(/\/id\/(\d+)/)?.[1]);
      const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(inj.details?.returnDate || '');
      if (!id || !date) continue;
      m.set(id, periodOf(new Date(Number(date[1]), Number(date[2]) - 1, Number(date[3]))));
    }
  }
  return m;
}
