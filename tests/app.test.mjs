// Unit tests for backup validation, service worker behavior, WCAG AA color
// contrast tokens, and HTML accessibility invariants.
// Run: node --test tests/*.test.mjs (no dependencies).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { isPlainObject, blank, normalize, validateBackup } from "../backup.js";

// ------------------------------------------------------------------ backup validation
test("validateBackup accepts a valid Nihongo Ears backup and pre-account backups", () => {
  const full = {
    app: "nihongo-ears",
    exported: "2026-12-11T00:00:00.000Z",
    state: {
      cards: { p1: { reps: 1, ease: 2.5, interval: 1, due: "2026-12-12", lapses: 0, learnedAt: "2026-12-11" } },
      activity: { "2026-12-11": { reviews: 2, learned: 1 } },
      used: [{ id: "p1", day: "2026-12-11", note: "cafe" }],
      catches: [{ id: 1, romaji: "yabai", english: "wild", note: "", day: "2026-12-11", inReview: false }],
      settings: { newPerDay: 15, direction: "mix", rate: 0.9, voice: "" },
    },
  };
  const s = validateBackup(full);
  assert.equal(s, full.state);
  const norm = normalize(s);
  assert.deepEqual(norm.others, {});
  assert.deepEqual(norm.deleted, {});
  assert.equal(norm.used[0].key, "l-2026-12-11-p1-0");
});

test("validateBackup rejects wrong app id, bare state, and non-object payloads", () => {
  for (const bad of [
    null,
    undefined,
    [],
    "nihongo-ears",
    { cards: {} },
    { app: "other-app", state: { cards: {} } },
    { app: "nihongo-ears", state: null },
    { app: "nihongo-ears", state: [] },
    { app: "nihongo-ears" },
  ]) {
    assert.throws(() => validateBackup(bad), /not a backup/);
  }
});

test("validateBackup rejects null, array, or primitive store objects", () => {
  for (const cards of [null, [], "x", 42, undefined]) {
    assert.throws(() => validateBackup({ app: "nihongo-ears", state: { cards } }), /not a backup/);
  }
  for (const store of ["activity", "settings", "others", "deleted"]) {
    for (const bad of [null, [], "bad", 123]) {
      assert.throws(
        () => validateBackup({ app: "nihongo-ears", state: { cards: {}, [store]: bad } }),
        /not a backup/,
        `expected ${store}=${JSON.stringify(bad)} to be rejected`,
      );
    }
  }
  for (const list of ["used", "catches", "tests"]) {
    for (const bad of [null, {}, "bad", 123]) {
      assert.throws(
        () => validateBackup({ app: "nihongo-ears", state: { cards: {}, [list]: bad } }),
        /not a backup/,
        `expected ${list}=${JSON.stringify(bad)} to be rejected`,
      );
    }
  }
});

test("normalize fills defaults, drops invalid entries, and keeps deterministic legacy keys", () => {
  assert.equal(isPlainObject({}), true);
  assert.equal(isPlainObject(null), false);
  assert.equal(isPlainObject([]), false);

  const norm = normalize({
    cards: null,
    activity: [],
    settings: "bad",
    used: [null, "bad", { id: "s1", day: "2026-12-01", note: "" }, { id: "s2", day: "2026-12-02", note: "", key: "keep" }],
    catches: [null, { id: 9, romaji: "maido" }],
  });
  assert.deepEqual(norm.cards, {});
  assert.deepEqual(norm.activity, {});
  assert.deepEqual(norm.settings, blank().settings);
  assert.deepEqual(norm.used, [
    { id: "s1", day: "2026-12-01", note: "", key: "l-2026-12-01-s1-0" },
    { id: "s2", day: "2026-12-02", note: "", key: "keep" },
  ]);
  assert.deepEqual(norm.catches, [{ id: 9, romaji: "maido" }]);
});

// ------------------------------------------------------------------ service worker
function loadSW({ fetchImpl, cacheStore = new Map(), timers } = {}) {
  const listeners = new Map();
  const addedRequests = [];
  let skipWaitingCalled = false;
  let claimCalled = false;
  const deletedCaches = [];

  class FakeRequest {
    constructor(input, init = {}) {
      this.url = typeof input === "string" ? new URL(input, "https://example.test/").href : input.url;
      this.cache = init.cache || "default";
      this.method = init.method || "GET";
      this.mode = init.mode || "cors";
    }
  }
  const makeResponse = (status, body = "", extra = {}) => ({
    status,
    ok: status >= 200 && status < 300,
    body,
    ...extra,
    clone() { return makeResponse(status, body, extra); },
  });
  const FakeResponse = {
    error: () => ({ type: "error", status: 0, ok: false }),
  };

  const cacheObj = {
    async addAll(reqs) {
      for (const r of reqs) {
        addedRequests.push(r);
        cacheStore.set(r.url, makeResponse(200, `cached:${r.url}`));
      }
    },
    async put(req, res) {
      cacheStore.set(req.url, res);
    },
  };

  const caches = {
    async open() { return cacheObj; },
    async keys() { return ["nihongo-v1", "nihongo-v2", "nihongo-v7", "nihongo-v8"]; },
    async delete(k) { deletedCaches.push(k); return true; },
    async match(req) {
      const url = typeof req === "string" ? new URL(req, "https://example.test/").href : req.url;
      return cacheStore.get(url);
    },
  };

  const self = {
    addEventListener(type, fn) { listeners.set(type, fn); },
    skipWaiting() { skipWaitingCalled = true; return Promise.resolve(); },
    clients: { claim() { claimCalled = true; return Promise.resolve(); } },
  };

  const sandbox = {
    self,
    location: { origin: "https://example.test" },
    URL,
    Request: FakeRequest,
    Response: FakeResponse,
    AbortController,
    setTimeout: timers?.setTimeout ?? setTimeout,
    clearTimeout: timers?.clearTimeout ?? clearTimeout,
    caches,
    fetch: fetchImpl || (async () => makeResponse(200, "live")),
  };
  vm.runInNewContext(readFileSync(new URL("../sw.js", import.meta.url), "utf8"), sandbox);
  return {
    listeners,
    addedRequests,
    deletedCaches,
    cacheStore,
    makeResponse,
    get skipWaitingCalled() { return skipWaitingCalled; },
    get claimCalled() { return claimCalled; },
  };
}

test("sw.js install reloads SHELL entries and activate cleans old caches", async () => {
  const sw = loadSW();
  let installPromise;
  sw.listeners.get("install")({ waitUntil(p) { installPromise = p; } });
  await installPromise;
  assert.ok(sw.skipWaitingCalled);
  assert.ok(sw.addedRequests.length > 0);
  for (const r of sw.addedRequests) assert.equal(r.cache, "reload");

  let activatePromise;
  sw.listeners.get("activate")({ waitUntil(p) { activatePromise = p; } });
  await activatePromise;
  assert.ok(sw.claimCalled);
  assert.deepEqual(sw.deletedCaches, ["nihongo-v1", "nihongo-v2", "nihongo-v7", "nihongo-v8"]);
});

test("sw.js fetch uses no-cache, caches only 200 via waitUntil, and falls back correctly", async () => {
  const seen = [];
  const sw = loadSW({
    fetchImpl: async (req, init) => {
      seen.push({ url: req.url, cache: init.cache, hasSignal: !!init.signal });
      if (req.url.endsWith("/ok.json")) return sw.makeResponse(200, "fresh");
      if (req.url.endsWith("/partial.json")) return sw.makeResponse(206, "partial");
      throw new Error("offline");
    },
  });
  sw.cacheStore.set("https://example.test/index.html", sw.makeResponse(200, "<html>shell</html>"));

  // 200 response is cached via waitUntil
  let resP, waitP;
  sw.listeners.get("fetch")({
    request: { url: "https://example.test/ok.json", method: "GET", mode: "cors" },
    respondWith(p) { resP = p; },
    waitUntil(p) { waitP = p; },
  });
  const okRes = await resP;
  await waitP;
  assert.equal(okRes.body, "fresh");
  assert.equal(seen[0].cache, "no-cache");
  assert.equal(seen[0].hasSignal, true);
  assert.equal(sw.cacheStore.get("https://example.test/ok.json")?.body, "fresh");

  // Non-200 (206) response is returned but NOT cached
  let resP2, waitP2 = null;
  sw.listeners.get("fetch")({
    request: { url: "https://example.test/partial.json", method: "GET", mode: "cors" },
    respondWith(p) { resP2 = p; },
    waitUntil(p) { waitP2 = p; },
  });
  const partialRes = await resP2;
  assert.equal(partialRes.status, 206);
  assert.equal(waitP2, null);
  assert.equal(sw.cacheStore.has("https://example.test/partial.json"), false);

  // Offline navigate request falls back to index.html
  let navP;
  sw.listeners.get("fetch")({
    request: { url: "https://example.test/some-route", method: "GET", mode: "navigate" },
    respondWith(p) { navP = p; },
    waitUntil() {},
  });
  const navRes = await navP;
  assert.equal(navRes.body, "<html>shell</html>");

  // Offline non-navigate cache miss returns Response.error()
  let assetP;
  sw.listeners.get("fetch")({
    request: { url: "https://example.test/missing.js", method: "GET", mode: "cors" },
    respondWith(p) { assetP = p; },
    waitUntil() {},
  });
  const assetRes = await assetP;
  assert.equal(assetRes.type, "error");
});

test("sw.js fetch aborts slow network after timeout and falls back to cache", async () => {
  let scheduledMs = null;
  const sw = loadSW({
    timers: {
      setTimeout(fn, ms) {
        scheduledMs = ms;
        queueMicrotask(fn);
        return 1;
      },
      clearTimeout() {},
    },
    fetchImpl: (_req, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }),
  });
  sw.cacheStore.set("https://example.test/app.js", sw.makeResponse(200, "cached-app"));

  let resP;
  sw.listeners.get("fetch")({
    request: { url: "https://example.test/app.js", method: "GET", mode: "cors" },
    respondWith(p) { resP = p; },
    waitUntil() {},
  });
  const res = await resP;
  assert.equal(scheduledMs, 2500);
  assert.equal(res.body, "cached-app");
});

// ------------------------------------------------------------------ WCAG AA contrast
function luminance(hex) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  assert.ok(m, `expected #rrggbb hex color, got ${hex}`);
  const [r, g, b] = [0, 2, 4]
    .map((i) => parseInt(m[1].slice(i, i + 2), 16) / 255)
    .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a, b) {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function parseColorTokens(css) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const light = {}, dark = {};
  const rule = /(@media[^{]*\{\s*)?:root\s*\{([^}]*)\}/g;
  for (const [, media, body] of src.matchAll(rule)) {
    const isDark = !!media && /prefers-color-scheme:\s*dark/.test(media);
    if (media && !isDark) continue;
    const into = isDark ? dark : light;
    for (const [, k, v] of body.matchAll(/--([\w-]+)\s*:\s*([^;]+);/g)) into[k] = v.trim();
  }
  return { light, dark: { ...light, ...dark } };
}

test("styles.css light and dark tokens meet WCAG AA (>= 4.5:1) contrast", () => {
  const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
  const themes = parseColorTokens(css);
  for (const [name, t] of Object.entries(themes)) {
    for (const fg of ["ink", "muted", "accent", "good", "warn"]) {
      for (const bg of ["bg", "surface", "surface-2"]) {
        const r = contrastRatio(t[fg], t[bg]);
        assert.ok(r >= 4.5, `${name}: --${fg} (${t[fg]}) on --${bg} (${t[bg]}) is ${r.toFixed(2)}:1 (< 4.5:1)`);
      }
    }
    const onSoft = contrastRatio(t.accent, t["accent-soft"]);
    assert.ok(onSoft >= 4.5, `${name}: --accent (${t.accent}) on --accent-soft (${t["accent-soft"]}) is ${onSoft.toFixed(2)}:1 (< 4.5:1)`);
    const onAccent = contrastRatio(t["accent-ink"], t.accent);
    assert.ok(onAccent >= 4.5, `${name}: --accent-ink (${t["accent-ink"]}) on --accent (${t.accent}) is ${onAccent.toFixed(2)}:1 (< 4.5:1)`);
  }
  const warnOnSoft = contrastRatio(themes.light.warn, themes.light["accent-soft"]);
  assert.ok(warnOnSoft >= 4.5, `light: --warn on --accent-soft is ${warnOnSoft.toFixed(2)}:1 (< 4.5:1)`);
});

// ------------------------------------------------------------------ HTML accessibility
test("index.html uses dedicated #announcer live region and accessible nav controls", () => {
  const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  const mainTag = html.match(/<main\b[^>]*>/)?.[0] || "";
  assert.ok(mainTag.includes('id="view"'));
  assert.equal(/aria-live=/.test(mainTag), false, "<main id='view'> must not carry aria-live");

  const announcer = html.match(/<div\b[^>]*id="announcer"[^>]*>/)?.[0] || "";
  assert.ok(announcer, "missing #announcer live region");
  assert.match(announcer, /class="visually-hidden"/);
  assert.match(announcer, /role="status"/);
  assert.match(announcer, /aria-live="polite"/);
  assert.match(announcer, /aria-atomic="true"/);

  const nav = html.match(/<nav\b[^>]*class="tabs"[\s\S]*?<\/nav>/)?.[0] || "";
  const buttons = [...nav.matchAll(/<button\b([^>]*)>/g)];
  assert.equal(buttons.length, 3);
  for (const [, attrs] of buttons) assert.match(attrs, /\btype="button"/);

  const svgs = [...nav.matchAll(/<svg\b([^>]*)>/g)];
  assert.equal(svgs.length, 3);
  for (const [, attrs] of svgs) assert.match(attrs, /\baria-hidden="true"/);
});

// ------------------------------------------------------------------ account-view resilience
import { setAccountHooks, markDirty, accountAutoSync } from "../account-view.js";

test("account-view tolerates localStorage QuotaExceededError and suppresses leaving abort errors", async () => {
  const prevStorageDesc = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const prevFetch = globalThis.fetch;
  // Node 20 (CI) has no navigator global; newer versions do.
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
  const session = {
    accessToken: "tok",
    refreshToken: "ref",
    expiresAt: Date.now() + 3600e3,
    user: { id: "u1", email: "a@example.com" },
  };
  setAccountHooks({
    getState: () => blank(),
    setState: () => {},
    deviceId: () => "devA",
    blank,
    render: () => {},
  });
  try {
    store.set("nihongo.account", JSON.stringify({ session, owner: "u1", dirty: true }));

    // Private mode / QuotaExceededError on write must not throw.
    throwOnSet = true;
    assert.doesNotThrow(() => markDirty());
    throwOnSet = false;

    // Aborted request on visibilitychange hidden (leaving: true) must NOT persist an error banner.
    globalThis.fetch = async () => { throw new DOMException("Aborted", "AbortError"); };
    await accountAutoSync({ leaving: true });
    const afterLeave = JSON.parse(store.get("nihongo.account"));
    assert.equal(afterLeave.error, undefined);
    assert.equal(afterLeave.dirty, true);

    // Same failure in foreground (leaving: false) DOES persist the error banner.
    await accountAutoSync({ leaving: false });
    const afterForeground = JSON.parse(store.get("nihongo.account"));
    assert.match(afterForeground.error, /Could not reach/);
  } finally {
    if (prevStorageDesc) Object.defineProperty(globalThis, "localStorage", prevStorageDesc);
    else delete globalThis.localStorage;
    globalThis.fetch = prevFetch;
    if (addedNavigator) delete globalThis.navigator;
  }
});
