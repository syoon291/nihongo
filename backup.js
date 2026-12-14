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
  return s;
}
