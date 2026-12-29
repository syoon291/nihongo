// Progress state defaults, normalization, and backup validation.
// Pure module (no DOM), shared by app.js and unit tests.

export const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

export const blank = () => ({
  cards: {},        // id -> { reps, ease, interval, due, lapses, learnedAt }
  activity: {},     // day -> { reviews, learned, spoken, used, practiced }
  used: [],         // { id, day, note }
  catches: [],      // { id, romaji, english, note, day, inReview }
  tests: [],        // { id, version, day, at, earComfort, goalNote, level, scores, answers }
  settings: { newPerDay: 20, direction: "listen", rate: 0.9, voice: "" },
  settingsAt: 0,    // when a synced setting last changed (ms)
  others: {},       // device -> day -> activity: other devices' counts, from the account
  deleted: {},      // "<store>\0<key>" -> ms: deletes, so they reach the account and other devices
});

// Saved or imported progress over a blank one, so new fields get defaults.
export function normalize(s) {
  const b = blank();
  const src = isPlainObject(s) ? s : {};
  const out = { ...b, ...src, settings: { ...b.settings, ...(isPlainObject(src.settings) ? src.settings : {}) } };
  for (const k of ["cards", "activity", "others", "deleted"]) if (!isPlainObject(out[k])) out[k] = {};
  for (const k of ["used", "catches", "tests"]) if (!Array.isArray(out[k])) out[k] = [];
  // A use logged before accounts gets a key, so it can sync. The key comes from
  // the entry itself, so loading or importing it again gives the same key.
  out.used = out.used.filter((u) => isPlainObject(u)).map((u, i) => (u.key ? u : { ...u, key: `l-${u.day}-${u.id}-${i}` }));
  out.catches = out.catches.filter((c) => isPlainObject(c));
  out.tests = out.tests.filter((t) => isPlainObject(t));
  return out;
}

const day = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
const safeKey = key => typeof key === "string" && key !== "" && !key.includes("\0")
  && !["__proto__", "prototype", "constructor"].includes(key);
export const validDeletion = (store, key) => ["cards", "catches"].includes(store) && safeKey(key);
const validDays = days => isPlainObject(days) && Object.entries(days).every(([k, d]) => day(k) && isPlainObject(d));

// A test result can come from either a file or another device. Earlier
// versions did not fill in every score. Check the fields that are present.
export function validTest(t) {
  if (!isPlainObject(t) || !Number.isFinite(t.id) || !day(t.day)
    || !Array.isArray(t.answers) || !t.answers.every(isPlainObject)) return false;
  if (t.scores === undefined) return true;
  const s = t.scores;
  if (!isPlainObject(s)) return false;
  const counts = (o, keys) => isPlainObject(o) && keys.every(k => !(k in o) || Number.isFinite(o[k]));
  return (s.overall === undefined || counts(s.overall, ["pct", "right", "total"]))
    && (s.ear === undefined || counts(s.ear, ["pct", "hintsUsed"]))
    && (s.speak === undefined || counts(s.speak, ["nailed", "total"]))
    && (s.byTier === undefined || (Array.isArray(s.byTier)
      && s.byTier.every(row => counts(row, ["tier", "right", "total", "pct"]))));
}

// Validate a parsed backup JSON object and return its raw state payload.
export function validateBackup(data) {
  if (!isPlainObject(data) || data.app !== "nihongo-ears") throw new Error("not a backup");
  const s = data.state;
  if (!isPlainObject(s) || !isPlainObject(s.cards)) throw new Error("not a backup");
  for (const k of ["activity", "settings", "others", "deleted"]) {
    if (s[k] !== undefined && !isPlainObject(s[k])) throw new Error("not a backup");
  }
  for (const k of ["used", "catches", "tests"]) {
    if (s[k] !== undefined && !Array.isArray(s[k])) throw new Error("not a backup");
  }
  const valid = Object.entries(s.cards).every(([k, card]) => safeKey(k) && isPlainObject(card) && day(card.due))
    && validDays(s.activity ?? {})
    && Object.entries(s.others ?? {}).every(([k, days]) => safeKey(k) && validDays(days))
    && (s.used ?? []).every(u => isPlainObject(u) && typeof u.id === "string" && day(u.day)
      && (u.key === undefined || safeKey(u.key)))
    && (s.catches ?? []).every(c => isPlainObject(c) && Number.isFinite(c.id) && typeof c.romaji === "string")
    && (s.tests ?? []).every(validTest)
    && Object.entries(s.deleted ?? {}).every(([id, at]) => {
      const [store, key, extra] = id.split("\0");
      return validDeletion(store, key) && extra === undefined && Number.isFinite(at);
    });
  if (!valid) throw new Error("not a backup");
  return s;
}
