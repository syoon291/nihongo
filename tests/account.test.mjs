// Unit tests for account.js: the sign-in calls and the progress sync, against
// a mocked backend. Run: node --test tests/*.test.mjs (no dependencies).
import { test } from "node:test";
import assert from "node:assert/strict";
import { configured, sendCode, verifyCode, deleteAccount, cloudSync, applyRows, stateToRows, rowsToState, mergeRows, rowsToPush, rowId, countChanged, AccountError } from "../account.js";
import { setAccountHooks, accountHTML, handleAccountSubmit, handleAccountAct, accountAutoSync } from "../account-view.js";
import { ACCOUNT_URL } from "../account-config.js";
import { accountConfigProblem } from "../scripts/account-rules.mjs";

const CFG = { url: "https://abcdefghijklmnopqrst.supabase.co", key: "sb_publishable_testtesttest" };
const SESSION = { accessToken: "tok", refreshToken: "ref", expiresAt: Date.now() + 3600e3, user: { id: "u1", email: "a@example.com" } };
const DEV = "devA";
const T = (s) => Date.parse(`2026-12-0${s}T00:00:00Z`);

const blank = () => ({ cards: {}, activity: {}, used: [], catches: [], tests: [], settings: { newPerDay: 20, direction: "listen", rate: 0.9, voice: "Kyoko" }, settingsAt: 0, others: {}, deleted: {} });
const card = (at, extra = {}) => ({ reps: 1, ease: 2.5, interval: 1, due: "2026-12-03", lapses: 0, learnedAt: "2026-12-01", at, ...extra });

// A fake backend: keeps rows, answers the pull, applies push the way the
// database function does (write only when edited_at is at least as new).
function backend(initial = []) {
  const rows = new Map(initial.map((r) => [rowId(r.store, r.key), structuredClone(r)]));
  const calls = [];
  const fetchFn = async (url, init) => {
    const u = new URL(url);
    calls.push({ path: u.pathname, init, url });
    const json = (status, body) => ({ ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body });
    if (u.pathname === "/rest/v1/records") {
      const all = [...rows.values()].sort((a, b) => (a.store + a.key < b.store + b.key ? -1 : 1));
      const offset = Number(u.searchParams.get("offset")), limit = Number(u.searchParams.get("limit"));
      return json(200, structuredClone(all.slice(offset, offset + limit)));
    }
    if (u.pathname === "/rest/v1/rpc/push") {
      let n = 0;
      for (const r of JSON.parse(init.body).rows) {
        const id = rowId(r.store, r.key), cur = rows.get(id);
        if (!cur || Date.parse(r.edited_at) >= Date.parse(cur.edited_at)) { rows.set(id, structuredClone(r)); n++; }
      }
      return json(200, n);
    }
    if (u.pathname === "/auth/v1/otp") return json(200, {});
    if (u.pathname === "/auth/v1/verify") return json(200, { access_token: "a", refresh_token: "r", expires_in: 3600, user: { id: "u1", email: "a@example.com" } });
    if (u.pathname === "/rest/v1/rpc/delete_my_account") return { ok: true, status: 204, text: async () => "" };
    return json(404, { message: "no" });
  };
  return { rows, calls, fetchFn };
}

test("accounts are off without both config values", () => {
  assert.equal(configured({ url: "", key: "" }), false);
  assert.equal(configured(CFG), true);
});

test("config rules: publishable key only, real project address only", () => {
  assert.equal(accountConfigProblem("", ""), "");
  assert.equal(accountConfigProblem(CFG.url, CFG.key), "");
  assert.match(accountConfigProblem(CFG.url, ""), /both/);
  assert.match(accountConfigProblem(CFG.url, "sb_secret_abcdefghijk"), /secret/);
  assert.match(accountConfigProblem(CFG.url, "eyJhbGciOiJIUzI1NiJ9.x.y"), /secret or legacy/);
  assert.match(accountConfigProblem("https://evil.example.com", CFG.key), /supabase\.co/);
});

test("sign-in asks for a code without creating users, and keeps the session", async () => {
  const b = backend();
  await sendCode(CFG, "a@example.com", b.fetchFn);
  assert.deepEqual(JSON.parse(b.calls[0].init.body), { email: "a@example.com", create_user: false });
  const s = await verifyCode(CFG, "a@example.com", "123456", b.fetchFn, 1000);
  assert.equal(s.user.id, "u1");
  assert.equal(s.expiresAt, 1000 + 3600e3);
});

test("tokens go only in headers, never the URL", async () => {
  const b = backend();
  await cloudSync(CFG, SESSION, { ...blank(), cards: { a: card(T(1)) } }, DEV, b.fetchFn);
  for (const c of b.calls) {
    assert.ok(!c.url.includes("tok"));
    assert.equal(c.init.headers.Authorization, "Bearer tok");
    assert.equal(c.init.credentials, "omit");
  }
});

test("an uninvited email gets a plain answer", async () => {
  const fetchFn = async () => ({ ok: false, status: 422, json: async () => ({ error_code: "otp_disabled", msg: "Signups not allowed for otp" }) });
  await assert.rejects(sendCode(CFG, "x@example.com", fetchFn), (e) => e instanceof AccountError && /not been invited/.test(e.message));
});

test("delete account calls the public delete function", async () => {
  const b = backend();
  await deleteAccount(CFG, SESSION, b.fetchFn);
  assert.equal(b.calls[0].path, "/rest/v1/rpc/delete_my_account");
  assert.equal(b.calls[0].init.headers["Content-Profile"], "public");
});

test("progress round-trips through rows, and the voice never leaves the device", () => {
  const s = { ...blank(), cards: { a: card(T(1)), "c-5": card(T(2)) }, catches: [{ id: 5, romaji: "shoganai", english: "", note: "", day: "2026-12-01", inReview: true, at: T(2) }],
    used: [{ id: "p1", day: "2026-12-01", note: "", key: "k1", at: T(1) }],
    tests: [{ id: 42, version: 1, day: "2026-12-02", at: T(2), earComfort: "keywords", goalNote: "", level: { tier: 2, label: "Tier 2" }, scores: { overall: { pct: 50 } }, answers: [{ q: "pt-01", result: "right" }] }],
    activity: { "2026-12-01": { reviews: 3, learned: 2, at: T(1) } },
    others: { devB: { "2026-12-01": { reviews: 4, at: T(1) } } }, settings: { ...blank().settings, direction: "mix" }, settingsAt: T(3) };
  const rows = stateToRows(s, DEV);
  const settings = rows.get(rowId("settings", "settings"));
  assert.deepEqual(settings.data, { newPerDay: 20, direction: "mix", rate: 0.9 });
  assert.ok(rows.has(rowId("activity", "devA/2026-12-01")));
  assert.ok(rows.has(rowId("activity", "devB/2026-12-01")));
  assert.ok(rows.has(rowId("tests", "42")));
  const back = rowsToState(rows, DEV, { ...blank(), settings: { ...blank().settings, voice: "Otoya" } });
  assert.deepEqual(back.cards, s.cards);
  assert.deepEqual(back.catches, s.catches);
  assert.deepEqual(back.used, s.used);
  assert.deepEqual(back.tests, s.tests);
  assert.deepEqual(back.activity, s.activity);
  assert.deepEqual(back.others, s.others);
  assert.equal(back.settings.direction, "mix");
  assert.equal(back.settings.voice, "Otoya");
});

test("a use logged before accounts (no key) is not sent", () => {
  const rows = stateToRows({ ...blank(), used: [{ id: "p1", day: "2026-12-01", note: "" }] }, DEV);
  assert.equal(rows.size, 0);
});

test("the newer edit wins either way; a tie is broken the same way on both devices", () => {
  const local = stateToRows({ ...blank(), cards: { a: card(T(2), { reps: 2 }), b: card(T(1), { reps: 1 }), c: card(T(1), { reps: 1 }) } }, DEV);
  const remote = stateToRows({ ...blank(), cards: { a: card(T(1), { reps: 9 }), b: card(T(2), { reps: 9 }), c: card(T(1), { reps: 9 }) } }, DEV);
  const m = rowsToState(mergeRows(local, remote), DEV, blank());
  assert.equal(m.cards.a.reps, 2);
  assert.equal(m.cards.b.reps, 9);
  assert.equal(m.cards.c.reps, 9);
  const other = rowsToState(mergeRows(remote, local), DEV, blank());
  assert.equal(other.cards.c.reps, 9);
});

test("a card from before accounts keeps its reviewing against a newer, thinner copy", () => {
  const legacy = stateToRows({ ...blank(), cards: { x: card(undefined, { reps: 12, interval: 60 }), y: card(undefined, { reps: 1 }) } }, DEV);
  const fresh = stateToRows({ ...blank(), cards: { x: card(T(5), { reps: 1 }), y: card(T(5), { reps: 3 }) } }, DEV);
  const merged = mergeRows(legacy, fresh);
  assert.equal(merged.get(rowId("cards", "x")).data.reps, 12);
  assert.ok(Date.parse(merged.get(rowId("cards", "x")).edited_at) > T(5), "the kept copy is newer, so the database keeps it");
  assert.equal(merged.get(rowId("cards", "y")).data.reps, 3);
  // the other device agrees once it pulls the kept copy
  const back = mergeRows(fresh, new Map([[rowId("cards", "x"), merged.get(rowId("cards", "x"))]]));
  assert.equal(back.get(rowId("cards", "x")).data.reps, 12);
});

test("a delete is not a copy: it beats a card from before accounts", () => {
  const legacy = stateToRows({ ...blank(), cards: { x: card(undefined, { reps: 12 }) } }, DEV);
  const gone = stateToRows({ ...blank(), deleted: { [rowId("cards", "x")]: T(5) } }, DEV);
  assert.equal(mergeRows(legacy, gone).get(rowId("cards", "x")).deleted, true);
});

test("row keys that would reach an object's prototype are refused", () => {
  const bad = new Map([[rowId("cards", "__proto__"), { store: "cards", key: "__proto__", data: card(T(1)), edited_at: new Date(T(1)).toISOString(), deleted: false }],
    [rowId("activity", "__proto__/2026-12-01"), { store: "activity", key: "__proto__/2026-12-01", data: { n: 1 }, edited_at: new Date(T(1)).toISOString(), deleted: false }]]);
  const s = applyRows(blank(), bad, DEV);
  assert.equal(Object.getPrototypeOf(s.cards), Object.prototype);
  assert.equal(({}).n, undefined);
});

test("a delete travels as a tombstone and beats an older record, not a newer one", () => {
  const del = rowId("catches", "5");
  const local = stateToRows({ ...blank(), deleted: { [del]: T(2) } }, DEV);
  const old = stateToRows({ ...blank(), catches: [{ id: 5, romaji: "x", at: T(1) }] }, DEV);
  assert.equal(rowsToState(mergeRows(local, old), DEV, blank()).catches.length, 0);
  const newer = stateToRows({ ...blank(), catches: [{ id: 5, romaji: "x", at: T(3) }] }, DEV);
  assert.equal(rowsToState(mergeRows(local, newer), DEV, blank()).catches.length, 1);
  assert.equal(local.get(del).deleted, true);
});

test("two devices' activity on the same day adds up instead of overwriting", async () => {
  const b = backend();
  const phone = { ...blank(), activity: { "2026-12-01": { reviews: 5, at: T(1) } } };
  await cloudSync(CFG, SESSION, phone, "phone", b.fetchFn);
  const laptop = { ...blank(), activity: { "2026-12-01": { reviews: 2, at: T(2) } } };
  const { rows } = await cloudSync(CFG, SESSION, laptop, "laptop", b.fetchFn);
  const merged = applyRows(laptop, rows, "laptop");
  assert.equal(merged.activity["2026-12-01"].reviews, 2);
  assert.equal(merged.others.phone["2026-12-01"].reviews, 5);
  assert.equal(b.rows.size, 2);
});

test("a sync uploads only what the account does not have yet", async () => {
  const b = backend();
  const s = { ...blank(), cards: { a: card(T(1)), b: card(T(1)) } };
  const first = await cloudSync(CFG, SESSION, s, DEV, b.fetchFn);
  assert.equal(first.pushed, 2);
  const again = await cloudSync(CFG, SESSION, s, DEV, b.fetchFn);
  assert.equal(again.pushed, 0);
  s.cards.a = card(T(2), { reps: 2 });
  const third = await cloudSync(CFG, SESSION, s, DEV, b.fetchFn);
  assert.equal(third.pushed, 1);
});

test("a new phone gets the account's progress back", async () => {
  const b = backend();
  await cloudSync(CFG, SESSION, { ...blank(), cards: { a: card(T(1)) }, catches: [{ id: 7, romaji: "yabai", at: T(1) }] }, "old", b.fetchFn);
  const fresh = blank();
  const { rows, pushed } = await cloudSync(CFG, SESSION, fresh, "new", b.fetchFn);
  assert.equal(pushed, 0);
  const s = applyRows(fresh, rows, "new");
  assert.ok(s.cards.a);
  assert.equal(s.catches[0].romaji, "yabai");
});

test("progress made while a sync runs is kept, not overwritten", async () => {
  const b = backend([{ store: "cards", key: "a", data: card(T(2), { reps: 5 }), edited_at: new Date(T(2)).toISOString(), deleted: false }]);
  const s = { ...blank(), cards: { a: card(T(1)) } };
  const { rows } = await cloudSync(CFG, SESSION, s, DEV, b.fetchFn);
  // Meanwhile the learner reviewed card a and learned card b.
  const now = { ...s, cards: { a: card(T(3), { reps: 6 }), b: card(T(3)) } };
  const out = applyRows(now, rows, DEV);
  assert.equal(out.cards.a.reps, 6);
  assert.ok(out.cards.b);
  assert.ok(countChanged(stateToRows(now, DEV), stateToRows(out, DEV)) === 0);
});

test("rows the app does not understand are neither applied nor uploaded over", async () => {
  const odd = [
    { store: "future", key: "x", data: { a: 1 }, edited_at: new Date(T(1)).toISOString(), deleted: false },
    { store: "cards", key: "bad", data: "nope", edited_at: new Date(T(1)).toISOString(), deleted: false },
  ];
  const b = backend(odd);
  const s = blank();
  const { rows, pushed } = await cloudSync(CFG, SESSION, s, DEV, b.fetchFn);
  assert.equal(pushed, 0);
  assert.deepEqual(applyRows(s, rows, DEV).cards, {});
  assert.equal(rowsToPush(rows, new Map()).length, 0);
  // a local record with the same key as an unreadable remote row is not written over it
  const local = { ...blank(), cards: { bad: card(T(5)) } };
  const merged = mergeRows(stateToRows(local, DEV), new Map(odd.map((r) => [rowId(r.store, r.key), r])));
  assert.equal(rowsToPush(merged, new Map(odd.map((r) => [rowId(r.store, r.key), r]))).length, 0);
});

test("only the configured project is ever called", async () => {
  const seen = [];
  const fetchFn = async (url) => { seen.push(new URL(url).origin); return { ok: true, status: 200, text: async () => "[]" }; };
  await cloudSync(CFG, SESSION, blank(), DEV, fetchFn);
  assert.deepEqual([...new Set(seen)], [CFG.url]);
});

test("pull pages through more than one answer", async () => {
  const many = Array.from({ length: 1500 }, (_, i) => ({ store: "cards", key: `k${String(i).padStart(4, "0")}`, data: card(T(1)), edited_at: new Date(T(1)).toISOString(), deleted: false }));
  const b = backend(many);
  const { pulled, pushed } = await cloudSync(CFG, SESSION, blank(), DEV, b.fetchFn);
  assert.equal(pulled, 1500);
  assert.equal(pushed, 0);
});

test("account switching isolates synthetic Account A and Account B with zero cross-account leakage", async () => {
  const prevStorageDesc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const prevFetch = globalThis.fetch;
  const prevConfirm = globalThis.confirm;
  const addedNavigator = !("navigator" in globalThis);
  if (addedNavigator) globalThis.navigator = { onLine: true };

  const store = new Map();
  let throwOnSet = false;
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    writable: true,
    value: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => {
        if (throwOnSet) throw new DOMException("Quota exceeded", "QuotaExceededError");
        store.set(k, String(v));
      },
      removeItem: (k) => store.delete(k),
    },
  });

  // Two isolated synthetic accounts behind the mocked configured origin.
  const users = {
    "learner-a@example.test": {
      id: "synth-user-a",
      email: "learner-a@example.test",
      token: "synth-token-a",
      rows: new Map([
        [rowId("cards", "b1-01"), { store: "cards", key: "b1-01", data: card(T(2), { reps: 3 }), edited_at: new Date(T(2)).toISOString(), deleted: false }],
        [rowId("catches", "101"), { store: "catches", key: "101", data: { id: 101, romaji: "alpha-word", english: "alpha", note: "only-a", day: "2026-12-02", inReview: false, at: T(2) }, edited_at: new Date(T(2)).toISOString(), deleted: false }],
      ]),
    },
    "learner-b@example.test": {
      id: "synth-user-b",
      email: "learner-b@example.test",
      token: "synth-token-b",
      rows: new Map([
        [rowId("cards", "b2-01"), { store: "cards", key: "b2-01", data: card(T(3), { reps: 4 }), edited_at: new Date(T(3)).toISOString(), deleted: false }],
        [rowId("catches", "202"), { store: "catches", key: "202", data: { id: 202, romaji: "beta-word", english: "beta", note: "only-b", day: "2026-12-03", inReview: false, at: T(3) }, edited_at: new Date(T(3)).toISOString(), deleted: false }],
      ]),
    },
  };
  const byToken = new Map(Object.values(users).map((u) => [`Bearer ${u.token}`, u]));
  const pushLog = [];
  const configuredOrigin = new URL(ACCOUNT_URL).origin;

  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    assert.equal(u.origin, configuredOrigin, "test must only touch mocked configured origin");
    const json = (status, body) => ({ ok: status < 400, status, text: async () => JSON.stringify(body), json: async () => body });
    if (u.pathname === "/auth/v1/otp") return json(200, {});
    if (u.pathname === "/auth/v1/verify") {
      const body = JSON.parse(init.body);
      const user = users[body.email];
      assert.ok(user, `unexpected email ${body.email}`);
      return json(200, { access_token: user.token, refresh_token: `ref-${user.id}`, expires_in: 3600, user: { id: user.id, email: user.email } });
    }
    if (u.pathname === "/auth/v1/logout") return { ok: true, status: 204, text: async () => "" };
    const authUser = byToken.get(init.headers?.Authorization);
    if (!authUser) return json(401, { message: "unauthorized" });
    if (u.pathname === "/rest/v1/records") {
      return json(200, structuredClone([...authUser.rows.values()]));
    }
    if (u.pathname === "/rest/v1/rpc/push") {
      const pushed = JSON.parse(init.body).rows;
      pushLog.push({ userId: authUser.id, rows: pushed });
      for (const r of pushed) authUser.rows.set(rowId(r.store, r.key), structuredClone(r));
      return json(200, pushed.length);
    }
    return json(404, { message: "not found" });
  };

  let appState = blank();
  let clearCalls = 0;
  let idleResolve = null;
  const waitIdle = () => new Promise((resolve) => { idleResolve = resolve; });
  setAccountHooks({
    getState: () => appState,
    setState: (next) => { appState = next; store.set("nihongo.v1", JSON.stringify(next)); },
    clearState: () => { clearCalls++; appState = blank(); store.delete("nihongo.v1"); },
    deviceId: () => DEV,
    blank,
    render: () => {
      if (idleResolve && !/Working…/.test(accountHTML())) {
        const done = idleResolve;
        idleResolve = null;
        done();
      }
    },
  });

  // Put a local-only notebook note in storage to verify it is never pushed to either account.
  store.set("nihongo.notebook.v1", JSON.stringify([{ id: "nA", kind: "note", text: "Private browser note" }]));

  const confirms = [];
  globalThis.confirm = (msg) => {
    if (/erase .*progress/i.test(msg)) assert.match(msg, /Notebook entries stay in this browser/);
    assert.ok(confirms.length > 0, `unexpected confirm: ${msg}`);
    return confirms.shift();
  };

  try {
    // 1. Sign in synthetic Account A
    let p = waitIdle();
    handleAccountSubmit({ dataset: { accountForm: "email" }, elements: { email: { value: "learner-a@example.test" } } });
    await p;
    p = waitIdle();
    handleAccountSubmit({ dataset: { accountForm: "code" }, elements: { code: { value: "123456" } } });
    await p;

    assert.ok(appState.cards["b1-01"], "Account A card loaded");
    assert.equal(appState.catches[0].romaji, "alpha-word");
    assert.equal(JSON.parse(store.get("nihongo.account")).owner, "synth-user-a");

    // 2. Sign out of Account A WITHOUT erasing local progress
    confirms.push(true, false);
    p = waitIdle();
    handleAccountAct("signout");
    await p;
    assert.equal(JSON.parse(store.get("nihongo.account")).owner, "synth-user-a");
    assert.ok(appState.cards["b1-01"], "local copy kept until erased");

    // 3. Sign in synthetic Account B while Account A's progress is still on the device
    p = waitIdle();
    handleAccountSubmit({ dataset: { accountForm: "email" }, elements: { email: { value: "learner-b@example.test" } } });
    await p;
    p = waitIdle();
    handleAccountSubmit({ dataset: { accountForm: "code" }, elements: { code: { value: "654321" } } });
    await p;

    // Cross-account guard must refuse sync and keep Account B's cloud data clean
    assert.equal(pushLog.filter((x) => x.userId === "synth-user-b").length, 0, "Account A data must never push to Account B");
    assert.equal(users["learner-b@example.test"].rows.has(rowId("cards", "b1-01")), false);
    assert.match(accountHTML(), /data-account="erase"/);

    // Auto-sync must be a no-op when signed in as a non-owner account (clears in-memory note too -> simulates reload)
    await accountAutoSync({ leaving: false });
    assert.equal(pushLog.filter((x) => x.userId === "synth-user-b").length, 0);
    // Regression check: Account panel stays open when signed in as a different user than owner, even with empty note
    assert.match(accountHTML(), /<details class="card" id="account" open>/);

    // 4. Erase this phone's progress for Account B (verify clearState runs and pulls ONLY Account B)
    confirms.push(true);
    p = waitIdle();
    handleAccountAct("erase");
    await p;

    assert.equal(clearCalls, 1, "eraseLocal must invoke clearState");
    assert.equal(JSON.parse(store.get("nihongo.account")).owner, "synth-user-b");
    assert.equal(appState.cards["b1-01"], undefined, "Account A card must not leak into Account B state");
    assert.ok(appState.cards["b2-01"], "Account B card loaded");
    assert.deepEqual(appState.catches.map((c) => c.romaji), ["beta-word"]);
    assert.equal(users["learner-b@example.test"].rows.has(rowId("cards", "b1-01")), false);
    assert.equal(users["learner-b@example.test"].rows.has(rowId("catches", "101")), false);
    for (const entry of pushLog) {
      for (const row of entry.rows) {
        assert.notEqual(row.store, "notebook", "notebook must never be pushed to cloud");
      }
    }

    // 5. Sign out Account B WITH erase cleans local progress even if storage quota is tight
    confirms.push(true, true);
    p = waitIdle();
    handleAccountAct("signout");
    await p;
    assert.equal(store.has("nihongo.v1"), false, "local progress key removed on sign-out erase");
    assert.deepEqual(appState.cards, {});
    assert.equal(JSON.parse(store.get("nihongo.account")).owner, undefined);

    // 6. Stale-tab cross-account isolation:
    // Tab 1 holds Account A's state in memory while Tab 2 erases A and links Account B in shared localStorage.
    p = waitIdle();
    handleAccountSubmit({ dataset: { accountForm: "email" }, elements: { email: { value: "learner-a@example.test" } } });
    await p;
    p = waitIdle();
    handleAccountSubmit({ dataset: { accountForm: "code" }, elements: { code: { value: "123456" } } });
    await p;
    assert.ok(appState.cards["b1-01"], "Tab 1 holds Account A progress in memory");

    const pushesBeforeStale = pushLog.filter((x) => x.userId === "synth-user-b").length;
    // Simulate Tab 2 erasing A (new era) and linking Account B in shared localStorage.
    store.delete("nihongo.v1");
    store.set("nihongo.account", JSON.stringify({
      session: { accessToken: "synth-token-b", refreshToken: "ref-synth-user-b", expiresAt: Date.now() + 3600e3, user: { id: "synth-user-b", email: "learner-b@example.test" } },
      owner: "synth-user-b",
      era: "tab2-erase-era",
      dirty: true,
    }));

    // Stale Tab 1 automatic sync and manual sync must NOT upload Account A's in-memory progress to Account B.
    await accountAutoSync({ leaving: false });
    await accountAutoSync({ leaving: true });
    assert.equal(pushLog.filter((x) => x.userId === "synth-user-b").length, pushesBeforeStale, "stale tab auto-sync must never upload A progress to B");
    assert.equal(users["learner-b@example.test"].rows.has(rowId("cards", "b1-01")), false);
    assert.match(accountHTML(), /Another tab changed accounts/);
    assert.doesNotMatch(accountHTML(), /data-account="sync"/);

    p = waitIdle();
    handleAccountAct("sync");
    await p;
    assert.equal(pushLog.filter((x) => x.userId === "synth-user-b").length, pushesBeforeStale, "stale tab manual sync must also refuse upload");
    assert.equal(users["learner-b@example.test"].rows.has(rowId("cards", "b1-01")), false);
  } finally {
    if (prevStorageDesc) Object.defineProperty(globalThis, "localStorage", prevStorageDesc);
    else delete globalThis.localStorage;
    globalThis.fetch = prevFetch;
    globalThis.confirm = prevConfirm;
    if (addedNavigator) delete globalThis.navigator;
  }
});
