import { test } from "node:test";
import assert from "node:assert/strict";
import { blank } from "../backup.js";
import {
  accountAutoSync, accountHTML, accountStale, handleAccountAct, markDirty,
  resetLocalProgress, setAccountHooks,
} from "../account-view.js";

const key = "nihongo.account";
const linked = (id) => ({
  session: {
    user: { id, email: id + "@example.test" },
    refreshToken: "synthetic-refresh", accessToken: "synthetic-access", expiresAt: Date.now() + 3600000,
  },
  owner: id, era: "era-" + id, dirty: true,
});

function fixture(t, overrides = {}) {
  const install = (name, value) => {
    const old = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value });
    t.after(() => old ? Object.defineProperty(globalThis, name, old) : Reflect.deleteProperty(globalThis, name));
  };
  const data = new Map([[key, JSON.stringify(linked("a"))]]);
  const storage = { getItem: k => data.get(k) ?? null, setItem: (k, v) => data.set(k, v) };
  install("localStorage", storage);
  install("navigator", { onLine: true });
  install("confirm", () => true);
  // Default to zero network access even on a broken code path.
  const fetch = t.mock.fn(async () => { throw new Error("unexpected request"); });
  install("fetch", fetch);
  const state = blank();
  const apply = t.mock.fn();
  setAccountHooks({ getState: () => state, setState: apply, blank, render() {}, deviceId: () => "test", progressCurrent: () => true, ...overrides });
  return { data, storage, state, fetch, apply };
}

for (const when of ["before sync", "during pull", "on reset", "on sign-out", "between batches", "on failure", "no switch"]) {
  test("automatic sync with a second tab: " + when, async t => {
    const { data, state, fetch, apply } = fixture(t);
    const count = when === "between batches" ? 1600 : 1;
    for (let i = 0; i < count; i++) state.cards["only-a-" + i] = { at: 1700000000000 + i, reps: 1 };
    let changed, reads = 0, writes = 0, staleRequests = 0;
    const switchTab = () => {
      const next = when === "on reset" ? { ...linked("a"), era: "reset" }
        : when === "on sign-out" ? { owner: "a", era: "era-a" } : linked("b");
      changed = JSON.stringify(next);
      data.set(key, changed);
    };
    fetch.mock.mockImplementation(async (url, init) => {
      if (changed) staleRequests++;
      const path = new URL(url).pathname;
      if (path === "/rest/v1/records") {
        reads++;
        if (["during pull", "on failure", "on reset", "on sign-out"].includes(when)) switchTab();
        if (when === "on failure") throw new Error("synthetic interruption");
        return new Response("[]");
      }
      if (path !== "/rest/v1/rpc/push") throw new Error("unexpected endpoint");
      writes++;
      if (when === "between batches" && writes === 1) switchTab();
      return new Response(String(JSON.parse(init.body).rows.length));
    });
    if (when === "before sync") switchTab();
    await accountAutoSync();
    if (when === "no switch") {
      assert.ok(reads && writes);
      assert.equal(accountStale(), false);
      return;
    }
    assert.ok(changed, "must reach the requested interruption");
    markDirty();
    assert.equal(staleRequests, 0);
    assert.equal(apply.mock.callCount(), 0);
    assert.equal(data.get(key), changed);
    assert.equal(accountStale(), true);
    assert.throws(() => resetLocalProgress(), /Reload/);
  });
}

test("unreadable or malformed ownership cannot turn into a new link", async t => {
  const { data, storage, fetch } = fixture(t);
  for (const raw of ["broken", "null", "[]", '{"owner":""}', '{"owner":42}', '{"era":{}}', '{"session":{"user":{"id":[]}}}']) {
    data.set(key, raw);
    setAccountHooks({});
    assert.equal(accountStale(), true, raw);
    assert.match(accountHTML(), /storage is unavailable/);
    assert.throws(() => resetLocalProgress());
    await accountAutoSync();
    assert.equal(data.get(key), raw);
  }
  storage.getItem = () => { throw new Error("blocked"); };
  setAccountHooks({});
  assert.equal(accountStale(), true);
  await accountAutoSync();
  assert.equal(fetch.mock.callCount(), 0);
});

test("refused marker writes leave progress intact", t => {
  const clearState = t.mock.fn();
  const { storage, data } = fixture(t, { clearState });
  const original = data.get(key);
  storage.setItem = () => { throw new Error("full"); };
  assert.throws(() => resetLocalProgress(), /Could not save/);
  assert.equal(data.get(key), original);
  assert.equal(clearState.mock.callCount(), 0);
});

test("a failed erase never releases ownership or starts a download", async t => {
  const { data, fetch } = fixture(t, { clearState() { throw new Error("erase refused"); } });
  data.set(key, JSON.stringify({ ...linked("b"), owner: "a" }));
  setAccountHooks({});
  handleAccountAct("erase");
  await new Promise(resolve => setImmediate(resolve));
  assert.match(accountHTML(), /erase refused/);
  assert.equal(JSON.parse(data.get(key)).owner, "a");
  assert.equal(fetch.mock.callCount(), 0);
});

test("first sync asks before sending even a lone deletion from an imported backup", async t => {
  const { data, state, fetch } = fixture(t);
  data.set(key, JSON.stringify({ session: linked("a").session }));
  setAccountHooks({});
  state.deleted["catches\0synthetic"] = 1700000000000;
  const prompt = t.mock.fn(() => false);
  Object.defineProperty(globalThis, "confirm", { value: prompt });
  handleAccountAct("sync");
  await new Promise(resolve => setImmediate(resolve));
  assert.match(prompt.mock.calls[0].arguments[0], /1 record/);
  assert.equal(fetch.mock.callCount(), 0);
  assert.equal(JSON.parse(data.get(key)).owner, undefined);
});

test("first upload excludes progress added during the download", async t => {
  const { data, state, fetch } = fixture(t);
  data.set(key, JSON.stringify({ session: linked("a").session }));
  setAccountHooks({});
  fetch.mock.mockImplementation(async () => {
    state.cards.later = { at: 1700000000000, reps: 1 };
    markDirty();
    return new Response("[]");
  });
  handleAccountAct("sync");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(JSON.parse(data.get(key)).owner, "a");
  assert.equal(JSON.parse(data.get(key)).dirty, true);
});

test("an interrupted first upload stays bound to the account that received it", async t => {
  const { data, state, fetch } = fixture(t);
  data.set(key, JSON.stringify({ session: linked("a").session }));
  setAccountHooks({});
  state.settingsAt = 1700000000000;
  let ownerAtPush;
  fetch.mock.mockImplementation(async (url, init) => {
    if (init.method === "GET") return new Response("[]");
    ownerAtPush = JSON.parse(data.get(key)).owner;
    throw new Error("response lost");
  });
  handleAccountAct("sync");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ownerAtPush, "a");
  const a = JSON.parse(data.get(key));
  assert.equal(a.owner, "a");
  assert.equal(a.dirty, true);
  assert.equal(a.lastSyncedAt, undefined);
});

test("a first-upload retry sends only the records confirmed before the token expired", async t => {
  const { data, state, fetch } = fixture(t);
  data.set(key, JSON.stringify({ session: linked("a").session }));
  setAccountHooks({});
  state.settingsAt = 1700000000000;
  const prompt = t.mock.fn(() => true);
  Object.defineProperty(globalThis, "confirm", { value: prompt });
  const pushes = [];
  fetch.mock.mockImplementation(async (url, init) => {
    if (init.method === "GET") return new Response("[]");
    if (new URL(url).pathname === "/auth/v1/token") return Response.json({
      access_token: "synthetic-new", refresh_token: "synthetic-next", expires_in: 3600,
      user: { id: "a", email: "a@example.test" },
    });
    const rows = JSON.parse(init.body).rows;
    pushes.push(rows.map(r => r.store));
    if (pushes.length === 1) {
      state.cards.late = { due: "2026-12-30", reps: 1, at: 1700000000050 };
      markDirty();
      return new Response("{}", { status: 401 });
    }
    return new Response(String(rows.length));
  });
  handleAccountAct("sync");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(prompt.mock.callCount(), 1);
  assert.deepEqual(pushes, [["settings"], ["settings"]]);
  assert.equal(JSON.parse(data.get(key)).dirty, true);
});

test("failed ownership reservation stops a first upload", async t => {
  const { data, storage, state, fetch } = fixture(t);
  data.set(key, JSON.stringify({ session: linked("a").session }));
  setAccountHooks({});
  state.settingsAt = 1700000000000;
  storage.setItem = (k, v) => {
    if (JSON.parse(v).owner) throw new Error("storage full");
    data.set(k, v);
  };
  fetch.mock.mockImplementation(async () => new Response("[]"));
  handleAccountAct("sync");
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(fetch.mock.calls.every(c => c.arguments[1].method === "GET"));
  assert.equal(JSON.parse(data.get(key)).owner, undefined);
});

for (const answer of ["0", "2", "null", "-1", "0.5", '"1"']) {
  test("an incomplete or invalid write count leaves sync pending: " + answer, async t => {
    const { data, state, fetch, apply } = fixture(t);
    state.settingsAt = 1700000000000;
    fetch.mock.mockImplementation(async (url, init) => new Response(init.method === "GET" ? "[]" : answer));
    await accountAutoSync();
    const a = JSON.parse(data.get(key));
    assert.equal(fetch.mock.callCount(), 2);
    assert.equal(a.lastSyncedAt, undefined);
    assert.equal(a.dirty, true);
    assert.ok(a.error);
    assert.equal(apply.mock.callCount(), 0);
  });
}

test("a newer save from another tab stops a late sync even for the same account", async t => {
  let current = true;
  const { data, state, fetch, apply } = fixture(t, { progressCurrent: () => current });
  state.settingsAt = 1700000000000;
  fetch.mock.mockImplementation(async () => {
    current = false;
    data.set(key, JSON.stringify(linked("a")));
    return new Response("[]");
  });
  await accountAutoSync();
  assert.equal(fetch.mock.callCount(), 1);
  assert.equal(accountStale(), true);
  assert.equal(apply.mock.callCount(), 0);
  assert.throws(() => resetLocalProgress(), /Reload/);
});

for (const malformed of [{ data: {} }, { deleted: "false" }, { edited_at: "invalid" }]) {
  test("sign-out warns when an unreadable record blocks saving a catch: " + Object.keys(malformed)[0], async t => {
    const { state, fetch, apply } = fixture(t);
    const ask = t.mock.fn(msg => !msg.startsWith("Signed out."));
    Object.defineProperty(globalThis, "confirm", { value: ask });
    state.catches.push({ id: 7, romaji: "synthetic", at: 1700000000000 });
    const remote = {
      store: "catches", key: "7", data: { id: 7, romaji: "older" },
      edited_at: "2026-12-01T00:00:00Z", deleted: false, ...malformed,
    };
    fetch.mock.mockImplementation(async (url, init) =>
      init.method === "GET" ? Response.json([remote]) : new Response(null, { status: 204 }));
    handleAccountAct("signout");
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(ask.mock.callCount(), 2);
    assert.match(ask.mock.calls[1].arguments[0], /only on this phone/);
    assert.equal(apply.mock.callCount(), 0);
    assert.equal(state.catches[0].romaji, "synthetic");
    assert.ok(fetch.mock.calls.every(c => !c.arguments[0].includes("/rpc/push")));
  });
}

test("an edit during sign-out cannot get a false all-saved message", async t => {
  const { state, fetch } = fixture(t);
  const ask = t.mock.fn(msg => !msg.startsWith("Signed out."));
  Object.defineProperty(globalThis, "confirm", { value: ask });
  fetch.mock.mockImplementation(async (url, init) => {
    if (init.method === "GET") return new Response("[]");
    state.settingsAt = 1700000000000;
    markDirty();
    return new Response(null, { status: 204 });
  });
  handleAccountAct("signout");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(ask.mock.callCount(), 2);
  assert.doesNotMatch(ask.mock.calls[1].arguments[0], /your account keeps its copy/);
  assert.match(ask.mock.calls[1].arguments[0], /lost/);
});

test("an unsupported account deletion cannot erase a use or break its backup", async t => {
  const { state, fetch, apply, data } = fixture(t);
  state.used.push({ id: "example", key: "example-use", day: "2026-01-01" });
  fetch.mock.mockImplementation(async () => Response.json([{
    store: "used", key: "example-use", deleted: true, edited_at: "2026-12-01T00:00:00Z",
  }]));
  await accountAutoSync();
  assert.equal(apply.mock.callCount(), 0);
  assert.equal(JSON.parse(data.get(key)).dirty, true);
});
