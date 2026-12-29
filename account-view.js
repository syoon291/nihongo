// The Account panel on Home: sign in with an emailed code, sync progress with
// the account, sign out, delete the account; and the automatic syncs (on open,
// on coming back to the app, and on leaving it after a change). The sign-in
// and the sync state live under their own localStorage key, nihongo.account,
// never in the progress object a backup carries.
import { ACCOUNT_URL, ACCOUNT_KEY } from "./account-config.js";
import { configured, sendCode, verifyCode, refreshSession, sessionFromLink, needsRefresh, signOut, deleteAccount, cloudSync, applyRows, stateToRows, countChanged, looksLikeEmail, looksLikeCode } from "./account.js";

const CFG = { url: ACCOUNT_URL, key: ACCOUNT_KEY };
const KEY = "nihongo.account";
// An automatic sync runs at most this often (a sync by hand always runs).
const AUTO_EVERY_MS = 15 * 60 * 1000;

// hooks from app.js: the progress object, replacing it (saved and redrawn),
// this device's id, a blank progress object, and a redraw.
let hooks = { getState: () => ({}), setState: () => {}, deviceId: () => "", blank: () => ({}), render: () => {} };
let tabOwner = null;
let tabEra = null;
let tabUser = null;
const reloadMessage = "Another tab changed accounts or updated this phone's progress. Reload this tab before continuing.";
const tabMatchesStorage = (a = acct()) => !a.unreadable && (a.owner ?? null) === tabOwner
  && (a.era ?? null) === tabEra && (a.session?.user?.id ?? null) === tabUser
  && hooks.progressCurrent?.() !== false;
function requireCurrent(a = acct()) {
  if (!tabMatchesStorage(a)) throw new Error(reloadMessage);
  return a;
}
export const accountStale = () => accountsOn() && !tabMatchesStorage();
export function setAccountHooks(h) {
  hooks = { ...hooks, ...h };
  const a = acct();
  tabOwner = a.owner ?? null;
  tabEra = a.era ?? null;
  tabUser = a.session?.user?.id ?? null;
}
export const accountsOn = () => configured(CFG);
// The last sync failed: the Settings button shows a dot.
export const accountProblem = () => accountsOn() && (!!acct().error || !tabMatchesStorage());

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

// { session: { accessToken, refreshToken, expiresAt, user: { id, email } },
//   owner: the id of the account this device's progress was synced with (set
//   means linked, and no other account may sync it), lastSyncedAt (ms),
//   error (the last automatic sync's failure), dirty (a change since the last
//   sync) }
const validId = (value) => typeof value === "string" && value.trim().length > 0;
function acct() {
  try {
    const a = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    if (a && typeof a === "object" && !Array.isArray(a)
      && (!("owner" in a) || validId(a.owner))
      && (!("era" in a) || validId(a.era))
      && (!("session" in a) || validId(a.session?.user?.id))) return a;
  } catch { /* Never treat unreadable ownership metadata as an unlinked phone. */ }
  return { unreadable: true };
}
function setAcct(patch) {
  const next = { ...requireCurrent(), ...patch };
  for (const k of Object.keys(next)) if (next[k] === undefined || next[k] === null || next[k] === "") delete next[k];
  try { localStorage.setItem(KEY, JSON.stringify(next)); }
  catch { throw new Error("Could not save account changes. Check browser storage and try again."); }
  // Change the tab's identity only after the ownership record is durable.
  tabOwner = next.owner ?? null;
  tabEra = next.era ?? null;
  tabUser = next.session?.user?.id ?? null;
}
function tryStatus(patch) {
  try { setAcct(patch); } catch { /* A status marker must never replace a different tab's data or hide a failed save. */ }
}

let busy = false;
let note = { msg: "", tone: "" };
let pendingEmail = "";
// Bumped when the typed code is spent (a new code, a failed one): app.js's redraw then does not put the old text back.
let codeRev = 0;
const say = (msg, tone = "") => { note = { msg, tone }; };
const linked = (a = acct()) => !!a.session && a.owner === a.session.user.id;

// app.js calls this after every save, so leaving the app sends the change up.
export function markDirty() { if (accountsOn() && linked() && tabMatchesStorage()) tryStatus({ dirty: true }); }

const when = (t) => {
  const mins = Math.round((Date.now() - t) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const d = new Date(t);
  return d.toDateString() === new Date().toDateString() ? `today ${d.toTimeString().slice(0, 5)}` : d.toLocaleDateString();
};

const PRIVACY = `
  <details class="privacy">
    <summary>What Nihongo Ears keeps about you</summary>
    <ul>
      <li><b>Your email address</b>, to sign in. No passwords: you get a code by email.</li>
      <li><b>Your progress</b>: the cards you learned and when they're due, daily practice counts, the words you caught with their notes, the phrases you logged using, and your settings (not the voice). Nothing else: no name, phone number, location or contacts.</li>
      <li><b>Sign-in records</b> the sign-in service keeps for security: when you signed in, your IP address and kind of browser.</li>
      <li><b>Who can see it:</b> only you, through the app; the database refuses your entries to anyone else signed in. The owner, who invited you, runs the database, so they could technically look, and they won't.</li>
      <li><b>Where:</b> on this phone, in a database run by Supabase in Tokyo, Japan, and in any encrypted backups. Only the owner can open those backups.</li>
      <li><b>No ads, analytics or trackers.</b></li>
      <li><b>Export</b> your progress any time (Export backup, above). <b>Delete my account</b> removes your account and its data from all apps on this service. Copies on your devices can remain. Encrypted backups normally expire after 14 days. Delayed backups can extend that window.</li>
    </ul>
  </details>`;

export function accountHTML() {
  if (!accountsOn()) return "";
  const a = acct();
  if (!tabMatchesStorage(a)) {
    const message = a.unreadable ? "Account storage is unavailable. Check browser storage and reload." : reloadMessage;
    return `<details class="card" id="account" open><summary>Account</summary><p class="msg bad">${esc(message)}</p></details>`;
  }
  const off = busy ? " disabled" : "";
  const status = busy || note.msg ? `<p class="msg ${note.tone}" role="status">${esc(busy ? "Working…" : note.msg)}</p>` : `<p class="msg" role="status"></p>`;
  let body;
  if (!a.session && pendingEmail) {
    body = `
      <p class="small muted" style="margin:0">Type the 6-digit code sent to ${esc(pendingEmail)}. It works once, for an hour.</p>
      <form class="stack" data-account-form="code">
        <div><label for="account-code">Code</label><input id="account-code" data-rev="${codeRev}" type="text" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></div>
        <button class="btn primary block" type="submit"${off}>Sign in</button>
      </form>
      <div class="row wrap-row">
        <button class="btn sm ghost" data-account="resend"${off}>Send a new code</button>
        <button class="btn sm ghost" data-account="other"${off}>Use a different email</button>
      </div>`;
  } else if (!a.session) {
    body = `
      ${a.error ? `<p class="msg bad">You were signed out (${esc(a.error)}), so syncing stopped. Sign in again to keep syncing.</p>` : ""}
      <p class="small muted" style="margin:0">Sign in with the email the owner invited, and your progress is kept in your account as well as on this phone, so another phone or a computer picks up where you left off. Invite only: no password, no sign-up.</p>
      ${PRIVACY}
      <form class="stack" data-account-form="email">
        <div><label for="account-email">Email</label><input id="account-email" type="email" name="email" autocomplete="email" autocapitalize="none" spellcheck="false" required></div>
        <label class="check"><input id="account-ok" type="checkbox" name="ok" required> I've read what Nihongo Ears keeps about me</label>
        <button class="btn primary block" type="submit"${off}>Email me a code</button>
      </form>`;
  } else {
    const other = a.owner && a.owner !== a.session.user.id;
    body = `
      <dl class="facts">
        <div><dt>Signed in as</dt><dd>${esc(a.session.user.email || "your account")}</dd></div>
        <div><dt>Last synced</dt><dd>${!other && a.lastSyncedAt ? esc(when(a.lastSyncedAt)) : "not yet"}</dd></div>
      </dl>
      ${other ? `<p class="small muted" style="margin:0">This phone's progress belongs to another account. It won't be sent to this one. Export a backup before erasing it if you need to keep unsynced progress.</p>` : ""}
      ${a.error ? `<p class="msg bad">Last automatic sync failed: ${esc(a.error)}</p>` : ""}
      ${!other && a.owner ? `<p class="small muted" style="margin:0">Syncs on its own when you open the app and after you practice. A sync merges: progress from both sides is kept, the newer change wins.</p>` : ""}
      ${!other && !a.owner ? `<p class="small muted" style="margin:0">Sync now once to send this phone's progress to your account and turn on syncing.</p>` : ""}
      <div class="row wrap-row">
        ${other ? `<button class="btn sm" data-account="erase"${off}>Erase this phone's progress…</button>` : `<button class="btn sm" data-account="sync"${off}>Sync now</button>`}
        <button class="btn sm ghost" data-account="signout"${off}>Sign out</button>
        <span class="spacer"></span>
        <button class="btn sm ghost danger" data-account="delete"${off}>Delete my account…</button>
      </div>
      ${PRIVACY}`;
  }
  // Closed until there is something to do or read; a redraw keeps it as the person left it.
  const open = !!(a.error || note.msg || busy || pendingEmail || (a.session && !linked(a)) || globalThis.document?.getElementById?.("account")?.open);
  const head = a.session ? (a.error ? "Account · sync failed" : "Account · signed in") : "Account";
  return `
  <details class="card" id="account"${open ? " open" : ""}>
    <summary>${head}</summary>
    <div class="stack" style="margin-top:14px">${body}${status}</div>
  </details>`;
}

async function run(job) {
  if (busy) return;
  busy = true;
  say("");
  hooks.render();
  try { requireCurrent(); await job(); }
  catch (e) { say(e.message, "bad"); }
  finally { busy = false; hooks.render(); }
}

// ---------- session ----------

async function refresh(session) {
  requireCurrent();
  let next;
  try { next = await refreshSession(CFG, session); }
  catch (e) {
    // Another tab may have rotated the refresh token first: its newer session is good.
    const stored = requireCurrent().session;
    if (stored && stored.refreshToken !== session.refreshToken) return stored;
    // The sign-in is gone for good (revoked, expired, account deleted): forget it.
    if (e.status === 400 || e.status === 401 || e.status === 403) setAcct({ session: null });
    throw e;
  }
  const stored = requireCurrent().session;
  if (!stored) throw new Error("You are signed out. Sign in again.");
  if (stored.refreshToken !== session.refreshToken) return stored;
  if (next.user.id !== session.user.id) throw new Error(reloadMessage);
  setAcct({ session: next });
  return next;
}

async function withSession(fn) {
  let session = requireCurrent().session;
  if (!session) throw new Error("You are signed out. Sign in again.");
  if (needsRefresh(session)) session = await refresh(session);
  try { return await fn(session); }
  catch (e) {
    if (e.status !== 401) throw e;
    requireCurrent();
    return fn(await refresh(session));
  }
}

async function signedIn(session) {
  setAcct({ session, error: null });
  pendingEmail = "";
  const { owner } = acct();
  if (owner && owner !== session.user.id) { say("Signed in. This phone's progress belongs to another account, so it was not synced.", "good"); return; }
  await accountSync({ interactive: true, fresh: true });
}

// ---------- actions ----------

// A form on the page: true when it was the Account panel's.
export function handleAccountSubmit(form) {
  const kind = form.dataset.accountForm;
  if (kind === "email") {
    const email = form.elements.email.value.trim().toLowerCase();
    run(async () => {
      if (!looksLikeEmail(email)) { say("That does not look like an email address.", "bad"); return; }
      await sendCode(CFG, email);
      pendingEmail = email;
      say("Code sent. Check your email.", "good");
    });
    return true;
  }
  if (kind === "code") {
    const code = form.elements.code.value.replace(/\s/g, "");
    run(async () => {
      if (!looksLikeCode(code)) { say("The code is 6 digits.", "bad"); return; }
      try { await signedIn(await verifyCode(CFG, pendingEmail, code)); }
      catch (e) { codeRev++; throw e; }
    });
    return true;
  }
  return false;
}

// A button on the page: true when it was the Account panel's.
export function handleAccountAct(act) {
  if (act === "resend") { run(async () => { await sendCode(CFG, pendingEmail); codeRev++; say("New code sent.", "good"); }); return true; }
  if (act === "other") { pendingEmail = ""; say(""); hooks.render(); return true; }
  if (act === "sync") { run(() => accountSync({ interactive: true })); return true; }
  if (act === "erase") { run(eraseForThisAccount); return true; }
  if (act === "signout") { run(signOutHere); return true; }
  if (act === "delete") { run(deleteMine); return true; }
  return false;
}

export const resetNote = () => (accountsOn() && linked() ? " Only progress already saved to your account can return on the next sync. Unsynced progress will be lost." : "");

// Invalidate suspended tabs before removing progress. Keep the ownership
// marker until the old records have actually been removed from this device.
export function resetLocalProgress() {
  if (busy) throw new Error("Wait for syncing to finish before resetting.");
  clearProgress();
}
function clearProgress() {
  if (accountsOn()) setAcct({ era: globalThis.crypto?.randomUUID?.() ?? String(Date.now()) + "-" + Math.random() });
  if (typeof hooks.clearState === "function") hooks.clearState();
  else hooks.setState(hooks.blank());
}
function eraseLocal() {
  clearProgress();
  setAcct({ owner: null, lastSyncedAt: null, error: null, dirty: null });
}

const notebookNotice = "Notebook entries stay in this browser. Anyone using it can read them.";

async function eraseForThisAccount() {
  if (!confirm(`Erase the other account's progress from this phone and load yours? Unsynced progress will be lost.\n\n${notebookNotice}`)) return;
  eraseLocal();
  await accountSync({ interactive: true });
}

async function signOutHere() {
  if (!confirm("Sign out? Your progress stays on this phone, and only this account can sync it again.")) return;
  const wasLinked = linked();
  // Send the latest progress up first, so the account's copy is current before an erase below.
  let synced = false;
  if (wasLinked) {
    try { await accountSync({ interactive: false }); synced = true; }
    catch (e) { console.warn("nihongo: last sync before sign-out failed", e.message); }
  }
  const current = requireCurrent().session;
  const confirmed = synced && !acct().dirty ? JSON.stringify(hooks.getState()) : null;
  // Best effort: the sign-in is forgotten here even if the server cannot be reached.
  if (current) await signOut(CFG, current).catch((e) => console.warn("nihongo: sign-out did not reach the server", e.message));
  synced = confirmed !== null && !requireCurrent().dirty && JSON.stringify(hooks.getState()) === confirmed;
  setAcct({ session: null, error: null, dirty: null });
  const keeps = synced ? "your account keeps its copy"
    : wasLinked ? "some progress may be only on this phone and would be lost"
    : "this phone's progress was never sent to your account, so erasing it loses it";
  if (confirm(`Signed out. Also erase the progress on this phone? If you erase it, ${keeps}.\n\n${notebookNotice}`)) {
    eraseLocal();
    say("Signed out, and this phone's progress erased.", "good");
  } else {
    say("Signed out.", "good");
  }
}

async function deleteMine() {
  const { session } = acct();
  if (!session) throw new Error("You are signed out. Sign in again.");
  if (!confirm(`Delete the account ${session.user.email}? This removes you and everything you logged, in Nihongo Ears and the owner's other apps, from the database. It cannot be undone.\n\n${notebookNotice}`)) return;
  await withSession((s) => deleteAccount(CFG, s));
  // owner stays (the deleted account's id): kept progress can then never go up
  // to whoever signs in next, only be erased.
  setAcct({ session: null, lastSyncedAt: null, error: null, dirty: null });
  if (confirm(`Your account is deleted. Also erase the progress on this phone?\n\n${notebookNotice}`)) {
    eraseLocal();
    say("Account deleted, and this phone's progress erased.", "good");
  } else {
    say("Account deleted. This phone keeps its progress, which no other account can sync.", "good");
  }
}

// ---------- sync ----------

// Merge this device's progress with the account's rows record by record,
// upload what changed and apply the merge here. A device not linked to any
// account yet asks before sending its progress up (fresh: right after
// signing in), and a device linked to another account never syncs.
async function accountSync({ interactive, fresh = false }) {
  // Keep the same consented snapshot even across a 401 and token refresh.
  let firstSnapshot;
  await withSession(async (session) => {
    const startAcct = requireCurrent();
    const owner = startAcct.owner ?? null;
    if (owner && owner !== session.user.id) throw new Error("This phone's progress belongs to another account. Erase it in Account to use this one.");
    const startedAt = Date.now();
    const deviceId = hooks.deviceId();
    // The app edits state in place. Keep the first upload limited to the
    // snapshot counted at consent, even while the download is in flight.
    if (!owner) firstSnapshot = structuredClone(hooks.getState());
    const before = firstSnapshot ?? hooks.getState();
    if (!owner) {
      if (!interactive) return;
      const n = stateToRows(before, deviceId).size;
      if (n > 0 && !confirm(`Send this phone's progress (${n} ${n === 1 ? "record" : "records"}) to the account ${session.user.email}? It is merged with anything already there: progress from both is kept, and where both have the same card, the newer change wins.`)) {
        say(fresh ? "Signed in. Nothing was sent: Sync now when you're ready." : "Sync cancelled. Nothing changed.");
        return;
      }
    }
    // Reserve the owner before any batch can reach the server. A lost
    // response or partial write must never leave the records up for grabs.
    setAcct({ owner: session.user.id, dirty: null });
    // Recheck before each request, including every page, retry and upload
    // batch. An already-sent request cannot be recalled.
    const checkedFetch = (...args) => {
      requireCurrent();
      return fetch(...args);
    };
    let rows, pushed;
    try { ({ rows, pushed } = await cloudSync(CFG, session, before, deviceId, checkedFetch)); }
    catch (e) { tryStatus({ dirty: true }); throw e; }
    requireCurrent();
    const current = hooks.getState();
    const next = applyRows(current, rows, deviceId);
    const currentRows = stateToRows(current, deviceId);
    const changed = countChanged(currentRows, stateToRows(next, deviceId));
    const changedMeanwhile = !!acct().dirty || (!!firstSnapshot && countChanged(stateToRows(before, deviceId), currentRows) > 0);
    if (changed && hooks.setState(next) === false) {
      tryStatus({ dirty: true });
      throw new Error("This phone could not save the update. Free space and sync again.");
    }
    setAcct({ lastSyncedAt: startedAt, error: null, dirty: changedMeanwhile || null });
    const parts = [pushed ? `${pushed} sent` : "", changed ? `${changed} updated from your account` : ""].filter(Boolean);
    say(`${fresh ? "Signed in and synced." : "Synced."}${parts.length ? ` ${parts.join(", ")}.` : ""}`, "good");
  });
}

// Automatic syncs: on open and on coming back to the app (at most every 15
// minutes), and on leaving it when something changed. Quiet: a failure is
// kept to show in the Account panel, never thrown.
export async function accountAutoSync({ leaving = false } = {}) {
  if (!accountsOn() || busy || navigator.onLine === false) return;
  const a = acct();
  if (!linked(a) || !tabMatchesStorage(a)) return;
  if (leaving ? !a.dirty : a.lastSyncedAt && Date.now() - a.lastSyncedAt < AUTO_EVERY_MS && !a.dirty) return;
  busy = true;
  try { await accountSync({ interactive: false }); }
  catch (e) {
    // On backgrounding (leaving: true), iOS Safari routinely aborts in-flight
    // requests; keep `dirty` for the next open instead of persisting an error
    // banner unless the session itself was cleared (e.g. revoked).
    if (!leaving || !acct().session) tryStatus({ error: e.message });
  }
  finally { busy = false; }
  note = { msg: "", tone: "" };
  if (!leaving) hooks.render();
}

// Is this URL hash the sign-in service's answer rather than the app's own?
export const isSignInHash = (hash) => /(^#|&)(access_token|error_description|error)=/.test(hash);

// The email link's landing: the sign-in service sends the browser back with
// the tokens (or an error) in the URL hash. The caller has already taken them
// out of the address bar.
export async function acceptSignInLink(hash) {
  if (!accountsOn()) return;
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  if (params.get("error") || params.get("error_description")) {
    say(`That sign-in link did not work${params.get("error_description") ? `: ${params.get("error_description")}` : ""}. Ask for a code instead.`, "bad");
    return;
  }
  if (!params.get("access_token")) return;
  await run(async () => {
    const session = await sessionFromLink(CFG, params);
    // Anyone invited could send a link that signs in to their own account, so ask.
    if (!confirm(`Sign in to Nihongo Ears as ${session.user.email}?`)) { say("Not signed in."); return; }
    await signedIn(session);
  });
}
