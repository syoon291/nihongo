// Accounts: sign in by email code and sync progress with the backend database
// (Supabase: its sign-in service and its database API, both over plain fetch).
// Pure functions with fetch passed in and no DOM, so they run under
// `node --test` with a mocked fetch as well as in the browser.
//
// - Sign-in is invite-only and has no passwords: the person asks for a code,
//   gets it by email and types it in (a link in the email would open Safari,
//   not the home-screen app). The backend never creates an account here.
// - The database keeps one row per record (backend repo: nihongo.records) and
//   shows each person only their own rows. A sync pulls every row, merges
//   record by record with this device's progress (the newer edit wins, deletes
//   travel as tombstones) and uploads only the rows the merge changed, through
//   nihongo.push, which keeps the newer edit when another device saved
//   meanwhile.
// - Tokens are passed in by the caller and only ever go into headers: never a
//   URL, a message or a log.

import { validDeletion, validTest } from "./backup.js";

const TIMEOUT_MS = 30000;
const PAGE = 1000;      // the backend's max rows per answer
const PUSH_BATCH = 500; // nihongo.push takes at most 1000 rows a call
const SCHEMA = "nihongo";
const APP = "Nihongo Ears";

export class AccountError extends Error {
  constructor(message, status = 0, code = "") {
    super(message);
    this.name = "AccountError";
    this.status = status;
    this.code = code;
  }
}

// cfg: { url: the project address, key: its publishable key } (account-config.js)
export const configured = (cfg) => !!(cfg && cfg.url && cfg.key);

// The only paths this module may call, on the configured project only.
const PATHS = new Set(["/auth/v1/otp", "/auth/v1/verify", "/auth/v1/token", "/auth/v1/user", "/auth/v1/logout", "/rest/v1/records", "/rest/v1/rpc/push", "/rest/v1/rpc/delete_my_account"]);

async function call(cfg, fetchFn, path, { method = "GET", token, profile, body, query = "" } = {}) {
  if (!configured(cfg)) throw new AccountError(`Accounts are not set up in ${APP}.`);
  if (!PATHS.has(path)) throw new AccountError("Refusing to call that address.");
  const url = `${cfg.url}${path}${query}`;
  // Hard guard: nothing leaves for any host but the configured project.
  if (new URL(url).origin !== new URL(cfg.url).origin) throw new AccountError("Refusing to call that address.");
  const headers = { apikey: cfg.key, Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (profile && method === "GET") headers["Accept-Profile"] = profile;
  if (profile && method !== "GET") headers["Content-Profile"] = profile;
  const signal = typeof AbortSignal !== "undefined" && AbortSignal.timeout ? AbortSignal.timeout(TIMEOUT_MS) : undefined;
  let res;
  try { res = await fetchFn(url, { method, headers, cache: "no-store", credentials: "omit", signal, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new AccountError(`Could not reach the ${APP} server. Check the connection and try again.`); }
  if (res.ok) {
    if (res.status === 204) return null;
    const text = await res.text();
    try { return text ? JSON.parse(text) : null; }
    catch { throw new AccountError(`The ${APP} server sent an answer the app cannot read.`); }
  }
  let detail = {};
  try { detail = (await res.json()) || {}; } catch {}
  const code = String(detail.error_code || detail.code || detail.error || "");
  const msg = String(detail.msg || detail.message || detail.error_description || "");
  throw new AccountError(explain(res.status, code, msg), res.status, code);
}

function explain(status, code, msg) {
  if (code === "otp_disabled" || code === "signup_disabled" || /signups not allowed/i.test(msg)) return "That email has not been invited. Ask the owner for an invite.";
  if (code === "otp_expired" || (/expired|invalid/i.test(msg) && status < 500 && /token|otp|code/i.test(msg))) return "That code is wrong or has expired. Ask for a new one.";
  if (status === 429 || code === "over_email_send_rate_limit" || code === "over_request_rate_limit") return "Too many tries. Wait a minute and try again.";
  if (status === 401 || code === "refresh_token_not_found" || code === "session_not_found" || code === "bad_jwt") return "You are signed out. Sign in again.";
  if (status >= 500) return `The ${APP} server had a problem (${status}). Try again later.`;
  return `The ${APP} server refused that (${status}${msg ? `: ${msg}` : ""}).`;
}

export const looksLikeEmail = (s) => typeof s === "string" && s.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
export const looksLikeCode = (s) => /^\d{6}$/.test(s);

// Email a sign-in code. create_user: false, so this never makes an account:
// only invited people get a code.
export async function sendCode(cfg, email, fetchFn = fetch) {
  await call(cfg, fetchFn, "/auth/v1/otp", { method: "POST", body: { email, create_user: false } });
}

// What the app keeps of a sign-in: the tokens, when the access token expires,
// and the person's id and email (shown in the Account panel).
function toSession(out, now) {
  if (!out || typeof out.access_token !== "string" || typeof out.refresh_token !== "string" || !out.user?.id) throw new AccountError(`The ${APP} server sent an unexpected sign-in answer.`);
  const expiresAt = Number.isFinite(out.expires_at) ? out.expires_at * 1000 : now + (Number(out.expires_in) || 3600) * 1000;
  return { accessToken: out.access_token, refreshToken: out.refresh_token, expiresAt, user: { id: String(out.user.id), email: String(out.user.email || "") } };
}

export async function verifyCode(cfg, email, code, fetchFn = fetch, now = Date.now()) {
  return toSession(await call(cfg, fetchFn, "/auth/v1/verify", { method: "POST", body: { type: "email", email, token: code } }), now);
}

export async function refreshSession(cfg, session, fetchFn = fetch, now = Date.now()) {
  return toSession(await call(cfg, fetchFn, "/auth/v1/token", { method: "POST", query: "?grant_type=refresh_token", body: { refresh_token: session.refreshToken } }), now);
}

// A session from the email link's landing (the tokens arrive in the URL hash).
export async function sessionFromLink(cfg, params, fetchFn = fetch, now = Date.now()) {
  const access = params.get("access_token"), refresh = params.get("refresh_token");
  if (!access || !refresh) throw new AccountError("That sign-in link is incomplete. Ask for a new code.");
  const user = await call(cfg, fetchFn, "/auth/v1/user", { token: access });
  const expiresAt = Number(params.get("expires_at"));
  return toSession({ access_token: access, refresh_token: refresh, expires_at: Number.isFinite(expiresAt) && expiresAt > 0 ? expiresAt : undefined, expires_in: Number(params.get("expires_in")) || 3600, user }, now);
}

// The session is due for a refresh a minute before it expires.
export const needsRefresh = (session, now = Date.now()) => !session.expiresAt || session.expiresAt - 60000 <= now;

export async function signOut(cfg, session, fetchFn = fetch) {
  await call(cfg, fetchFn, "/auth/v1/logout", { method: "POST", token: session.accessToken, query: "?scope=local" });
}

// Deletes the signed-in person and every row they own, in every app.
export async function deleteAccount(cfg, session, fetchFn = fetch) {
  await call(cfg, fetchFn, "/rest/v1/rpc/delete_my_account", { method: "POST", token: session.accessToken, profile: "public", body: {} });
}

// ---------- progress <-> rows ----------
//
// The progress object (app.js) becomes one row per record:
//   cards     key: card id            edited: card.at
//   catches   key: catch id           edited: catch.at
//   used      key: entry.key          edited: entry.at
//   activity  key: <device>/<day>     edited: day.at   one row per device and
//             day, written only by that device, so two phones' counts add up
//             instead of overwriting each other
//   settings  key: settings           edited: settingsAt (the voice stays on
//             the device: voices differ between phones)
// A delete is a tombstone row (deleted: true). `at` is the device's time in ms
// of the last edit; progress from before accounts has none and counts as the
// oldest edit.

export const STORES = ["cards", "catches", "used", "activity", "settings", "tests"];
export const SYNCED_SETTINGS = ["newPerDay", "direction", "rate"];
const SEP = "\u0000";
export const rowId = (store, key) => `${store}${SEP}${key}`;
// An edit time as the database stores it. A time over a year ahead (a corrupt
// record, a clock far ahead) is pulled back, so it cannot break every sync.
const iso = (t) => new Date(Number.isFinite(t) && t > 0 ? Math.min(t, Math.floor(Date.now() / 864e5) * 864e5 + 365 * 864e5) : 0).toISOString();
const ms = (v) => { const t = Date.parse(v); return Number.isNaN(t) ? 0 : t; };
const isObj = (v) => !!v && typeof v === "object" && !Array.isArray(v);

// JSON with object keys sorted, so a record that round-tripped through the
// database (which reorders keys) compares equal to the same record here.
export function stableJson(v) {
  if (Array.isArray(v)) return `[${v.map(stableJson).join(",")}]`;
  if (v && typeof v === "object") return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stableJson(v[k])}`).join(",")}}`;
  return JSON.stringify(v) ?? "null";
}

const pickSettings = (s) => Object.fromEntries(SYNCED_SETTINGS.filter((k) => s?.[k] !== undefined).map((k) => [k, s[k]]));

// Progress -> rows, keyed by rowId. A tombstone is a row only when no live
// record has its key.
export function stateToRows(state, deviceId) {
  const rows = new Map();
  const put = (store, key, data, at) => rows.set(rowId(store, key), { store, key, data, edited_at: iso(at), deleted: false });
  for (const [id, c] of Object.entries(state.cards || {})) put("cards", id, c, c.at);
  for (const c of state.catches || []) put("catches", String(c.id), c, c.at);
  for (const u of state.used || []) if (u.key) put("used", u.key, u, u.at);
  for (const t of state.tests || []) if (Number.isFinite(t?.id)) put("tests", String(t.id), t, t.at);
  for (const [day, a] of Object.entries(state.activity || {})) put("activity", `${deviceId}/${day}`, a, a.at);
  for (const [dev, days] of Object.entries(state.others || {})) for (const [day, a] of Object.entries(days)) put("activity", `${dev}/${day}`, a, a.at);
  if (state.settingsAt) put("settings", "settings", pickSettings(state.settings), state.settingsAt);
  for (const [id, at] of Object.entries(state.deleted || {})) {
    if (rows.has(id)) continue;
    const i = id.indexOf(SEP);
    if (i < 1) continue;
    rows.set(id, { store: id.slice(0, i), key: id.slice(i + 1), data: { at }, edited_at: iso(at), deleted: true });
  }
  return rows;
}

const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const isDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

// Is this a row the merge understands? Anything else (malformed, or a newer
// app's store) is left out of the progress and never uploaded over.
function usable(r) {
  if (!r || !STORES.includes(r.store) || typeof r.key !== "string" || !r.key) return false;
  if (typeof r.deleted !== "boolean" || typeof r.edited_at !== "string" || !Number.isFinite(Date.parse(r.edited_at))) return false;
  if (r.key.split("/").some((part) => UNSAFE_KEYS.has(part))) return false;
  if (r.deleted) return validDeletion(r.store, r.key);
  const d = r.data;
  if (!isObj(d)) return false;
  if (r.store === "cards") return isDay(d.due);
  if (r.store === "catches") return Number.isFinite(d.id) && String(d.id) === r.key && typeof d.romaji === "string";
  if (r.store === "used") return typeof d.id === "string" && d.key === r.key && isDay(d.day);
  if (r.store === "tests") return validTest(d) && String(d.id) === r.key;
  if (r.store === "activity") return r.key.lastIndexOf("/") > 0 && isDay(r.key.slice(r.key.lastIndexOf("/") + 1));
  return r.key === "settings";
}

// Rows -> progress. `base` is the device's current progress: what rows do not
// carry (the voice, anything newer) is kept from it.
export function rowsToState(rows, deviceId, base) {
  const s = { ...base, cards: {}, catches: [], used: [], tests: [], activity: {}, others: {}, deleted: {}, settings: { ...base.settings } };
  for (const r of rows.values()) {
    if (!usable(r)) continue;
    if (r.deleted) { s.deleted[rowId(r.store, r.key)] = ms(r.edited_at); continue; }
    const d = r.data;
    if (r.store === "cards") s.cards[r.key] = d;
    else if (r.store === "catches") s.catches.push(d);
    else if (r.store === "used") s.used.push(d);
    else if (r.store === "tests") s.tests.push(d);
    else if (r.store === "activity") {
      const i = r.key.lastIndexOf("/");
      const dev = r.key.slice(0, i), day = r.key.slice(i + 1);
      if (dev === deviceId) s.activity[day] = d;
      else (s.others[dev] ||= {})[day] = d;
    } else { Object.assign(s.settings, pickSettings(d)); s.settingsAt = ms(r.edited_at); }
  }
  s.catches.sort((a, b) => Number(a.id) - Number(b.id));
  s.used.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : (a.at || 0) - (b.at || 0)));
  s.tests.sort((a, b) => Number(a.id) - Number(b.id));
  return s;
}

// How much reviewing a card row holds (lapses reset reps, so both count).
const history = (r) => (!r.deleted && r.store === "cards" && isObj(r.data) ? (Number(r.data.reps) || 0) + (Number(r.data.lapses) || 0) : -1);

// Record by record: the newer edit wins. Two exceptions, so devices agree and
// no reviewing is lost:
// - a card from before accounts has no edit time (epoch): against any other
//   live copy, the one with more reviewing wins (a delete is not a copy). When the old copy wins over a newer
//   one it takes a time just after it, so the database keeps it too.
// - an exact tie is broken the same way on every device (more reviewing, then
//   the larger JSON), so two devices never trade copies back and forth.
export function mergeRows(local, remote) {
  const out = new Map(local);
  for (const [id, r] of remote) {
    if (!usable(r)) continue;
    const l = local.get(id);
    if (!l) { out.set(id, r); continue; }
    const tr = ms(r.edited_at), tl = ms(l.edited_at);
    const hr = history(r), hl = history(l);
    if (tr !== tl && (tr === 0 || tl === 0) && hr !== hl && hr >= 0 && hl >= 0) {
      const older = tr === 0 ? r : l, newer = tr === 0 ? l : r;
      const at = Math.max(tr, tl) + 1;
      if (history(older) > history(newer)) out.set(id, { ...older, edited_at: iso(at), data: { ...older.data, at } });
      else out.set(id, newer);
    } else if (tr !== tl) { if (tr > tl) out.set(id, r); }
    else if (hr !== hl ? hr > hl : stableJson({ d: !!r.deleted, v: r.data ?? null }) > stableJson({ d: !!l.deleted, v: l.data ?? null })) out.set(id, r);
  }
  return out;
}

const same = (a, b) => !!a && !!b && !!a.deleted === !!b.deleted && ms(a.edited_at) === ms(b.edited_at) && stableJson(a.data ?? null) === stableJson(b.data ?? null);

// The merged rows the database does not have yet (new, or different).
// A remote row the app does not understand is never written over.
export const rowsToPush = (merged, remote) => [...merged].filter(([id, row]) => { const r = remote.get(id); return !(r && !usable(r)) && !same(row, r); }).map(([, row]) => row);

// How many records differ between two sets of rows (what a sync changed here).
export const countChanged = (before, after) => [...after].filter(([id, row]) => !same(row, before.get(id))).length + [...before.keys()].filter((id) => !after.has(id)).length;

// Apply what came from the account to the device's current progress. Merging
// again with the current progress (not the copy the sync started from) keeps
// anything learned or reviewed while the sync was running: it is newer, so it
// wins, and goes up with the next sync.
export function applyRows(current, rows, deviceId) {
  return rowsToState(mergeRows(stateToRows(current, deviceId), rows), deviceId, current);
}

// ---------- sync ----------

// Every row this person has, a page at a time.
export async function pullRows(cfg, session, fetchFn = fetch) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE) {
    const page = await call(cfg, fetchFn, "/rest/v1/records", {
      token: session.accessToken, profile: SCHEMA,
      query: `?select=store,key,data,edited_at,deleted&order=store.asc,key.asc&limit=${PAGE}&offset=${offset}`,
    });
    if (!Array.isArray(page)) throw new AccountError(`The ${APP} server sent an unexpected list of records.`);
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

export async function pushRows(cfg, session, rows, fetchFn = fetch) {
  let written = 0;
  for (let i = 0; i < rows.length; i += PUSH_BATCH) {
    const batch = rows.slice(i, i + PUSH_BATCH);
    const n = await call(cfg, fetchFn, "/rest/v1/rpc/push", { method: "POST", token: session.accessToken, profile: SCHEMA, body: { rows: batch } });
    // Another device can have saved a newer version since the pull. The
    // next sync must merge that version before reporting success here.
    if (n !== batch.length) throw new AccountError("Some progress could not be confirmed. Keep this copy and sync again.");
    written += n;
  }
  return written;
}

// One sync: pull, merge with `state` (this device's progress), upload what
// the merge changed. Returns the merged rows (for applyRows), how many rows
// came down and how many went up.
export async function cloudSync(cfg, session, state, deviceId, fetchFn = fetch) {
  const pulled = await pullRows(cfg, session, fetchFn);
  const remote = new Map(pulled.map((r) => [rowId(r.store, r.key), r]));
  const local = stateToRows(state, deviceId);
  // Unknown rows without a local counterpart can be ignored. A collision
  // would silently prevent a local change from ever reaching the account.
  for (const [id, row] of remote) {
    if (local.has(id) && !usable(row)) {
      throw new AccountError("An account record could not be read. Keep this phone’s progress and export a backup before erasing anything.");
    }
  }
  const merged = mergeRows(local, remote);
  const push = rowsToPush(merged, remote);
  const written = push.length ? await pushRows(cfg, session, push, fetchFn) : 0;
  return { rows: merged, pulled: pulled.length, pushed: push.length, written };
}
