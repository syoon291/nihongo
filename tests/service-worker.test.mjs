import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const script = readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const scope = "https://example.test/apps/nihongo/";
const url = (path) => new URL(path, scope).href;

// A shared origin with separate named caches. An unscoped match searches them
// in creation order, so a sibling can have a conflicting entry for our URL.
function worker({ fetch = async () => { throw new Error("offline"); }, timers = {} } = {}) {
  const handlers = {};
  const stores = new Map();
  const added = [], deleted = [], requests = [];
  let installed, skipped = false, claimed = false;

  function seed(name, files = {}) {
    stores.set(name, new Map(Object.entries(files).map(([path, body]) => [url(path), new Response(body)])));
  }
  const caches = {
    async keys() { return [...stores.keys()]; },
    async delete(name) { deleted.push(name); return stores.delete(name); },
    async open(name) {
      if (!stores.has(name)) seed(name);
      const store = stores.get(name);
      return {
        async addAll(entries) {
          installed = name;
          for (const request of entries) {
            added.push(request);
            store.set(request.url, new Response("shell:" + request.url));
          }
        },
        async put(request, response) { store.set(request.url, response); },
      };
    },
    async match(request, { cacheName, ignoreSearch } = {}) {
      const key = (href) => ignoreSearch ? href.split("?")[0] : href;
      const target = key(typeof request === "string" ? url(request) : request.url);
      const candidates = cacheName === undefined ? stores.values() : [stores.get(cacheName)];
      for (const store of candidates) {
        for (const [href, response] of store ?? []) {
          if (key(href) === target) return response.clone();
        }
      }
    },
  };
  const self = {
    registration: { scope },
    addEventListener(type, handler) { handlers[type] = handler; },
    async skipWaiting() { skipped = true; },
    clients: { async claim() { claimed = true; } },
  };
  runInNewContext(script, {
    self, caches, location: new URL(url("sw.js")), URL, Response, AbortController,
    Request: class extends Request { constructor(input, init) { super(url(input), init); } },
    fetch(request, init) { requests.push({ request, init }); return fetch(request, init); },
    setTimeout, clearTimeout, ...timers,
  });

  async function dispatch(type, request) {
    const pending = [];
    let response;
    handlers[type]({
      request,
      waitUntil(promise) { pending.push(promise); },
      respondWith(promise) { response = promise; },
    });
    const result = await response;
    await Promise.all(pending);
    return { result, waits: pending.length };
  }
  return {
    stores, seed, added, deleted, requests,
    async install() {
      await dispatch("install");
      assert.ok(skipped);
      return installed;
    },
    async activate() {
      await dispatch("activate");
      assert.ok(claimed);
    },
    request(path, { mode = "cors", method = "GET", headers = {} } = {}) {
      return dispatch("fetch", { url: url(path), mode, method, headers: new Headers(headers) });
    },
  };
}

test("install reloads the shell into a new numbered Nihongo cache", async () => {
  const sw = worker();
  const current = await sw.install();
  assert.match(current, /^nihongo-v\d+$/);
  assert.ok(Number(current.slice("nihongo-v".length)) > 16);
  const shell = sw.stores.get(current);
  for (const file of ["./", "index.html", "app.js", "notebook.js", "walk.js", "content.json"]) {
    assert.ok(shell.has(url(file)), file);
  }
  for (const request of sw.added) assert.equal(request.cache, "reload");
});

test("activation deletes only earlier numbered Nihongo shells on the shared origin", async () => {
  const sw = worker();
  const current = await sw.install();
  const version = Number(current.slice("nihongo-v".length));
  const older = ["nihongo-v1", "nihongo-v9", "nihongo-v" + (version - 1)];
  const keep = [
    "nihongo-v" + (version + 1), "nihongo-v" + (version * 10), "sibling-v1",
    "nihongo-media", "nihongo-v1-preview", "other-nihongo-v1", "nihongo-v", "nihongo-v1.5", "nihongo-v01",
  ];
  for (const name of [...older, ...keep]) sw.seed(name);
  await sw.activate();
  assert.deepEqual(sw.deleted.sort(), older.sort());
  assert.deepEqual([...sw.stores.keys()], [current, ...keep]);
});

test("offline GET ignores the query but never takes a resource from another cache", async () => {
  const sw = worker();
  sw.seed("sibling-v1", { "app.js": "foreign", "missing.js": "foreign" });
  sw.seed("nihongo-v9999", { "new.js": "future" });
  await sw.install();
  for (const file of ["app.js", "notebook.js", "styles.css", "content.json"]) {
    const { result } = await sw.request(file + "?revision=2");
    assert.equal(await result.text(), "shell:" + url(file), file);
  }
  for (const path of ["missing.js", "new.js", "audio/missing.mp3"]) {
    assert.equal((await sw.request(path)).result.type, "error", path);
  }
});

test("offline navigation checks the requested page, then only this cache's index.html", async () => {
  const sw = worker();
  sw.seed("sibling-v1", { "index.html": "foreign", lesson: "foreign route" });
  const current = await sw.install();
  const page = await sw.request("./", { mode: "navigate" });
  assert.equal(await page.result.text(), "shell:" + url("./"));
  const fallback = await sw.request("lesson", { mode: "navigate" });
  assert.equal(await fallback.result.text(), "shell:" + url("index.html"));
  sw.stores.get(current).delete(url("index.html"));
  assert.equal((await sw.request("lesson", { mode: "navigate" })).result.type, "error");
});

test("POST and off-scope requests bypass the worker entirely", async () => {
  const sw = worker({ fetch: async () => new Response("network") });
  await sw.install();
  for (const [path, options] of [
    ["app.js", { method: "POST" }], ["../other/app.js"], ["../nihongo-extra/app.js"],
    ["../other/", { mode: "navigate" }],
    ["/app.js"], ["https://other.test/apps/nihongo/app.js"],
  ]) {
    const { result, waits } = await sw.request(path, options);
    assert.equal(result, undefined, path);
    assert.equal(waits, 0, path);
  }
  assert.deepEqual(sw.requests, []);
});

test("online GET revalidates first and saves only 200 responses in the active cache via waitUntil", async () => {
  const sw = worker({
    fetch: async (request) => request.url.endsWith("app.js")
      ? new Response("fresh")
      : new Response("partial", { status: 206 }),
  });
  sw.seed("sibling-v1", { "app.js": "foreign" });
  const current = await sw.install();
  const ok = await sw.request("app.js");
  assert.equal(await ok.result.text(), "fresh");
  assert.equal(sw.requests[0].init.cache, "no-cache");
  assert.ok(sw.requests[0].init.signal instanceof AbortSignal);
  assert.equal(ok.waits, 1);
  assert.equal(await sw.stores.get(current).get(url("app.js")).text(), "fresh");
  assert.equal(await sw.stores.get("sibling-v1").get(url("app.js")).text(), "foreign");
  const partial = await sw.request("audio/clip.mp3");
  assert.equal(partial.result.status, 206);
  assert.equal(partial.waits, 0);
  assert.equal(sw.stores.get(current).has(url("audio/clip.mp3")), false);
});

test("a slow GET aborts after 2.5 seconds and falls back to the active cache", async () => {
  let scheduledMs;
  const sw = worker({
    timers: {
      setTimeout(fn, ms) { scheduledMs = ms; queueMicrotask(fn); return 1; },
      clearTimeout() {},
    },
    fetch: (_request, { signal }) => new Promise((_resolve, reject) => {
      signal.addEventListener("abort", () => reject(signal.reason));
    }),
  });
  sw.seed("sibling-v1", { "app.js": "foreign" });
  await sw.install();
  const { result } = await sw.request("app.js");
  assert.equal(scheduledMs, 2500);
  assert.equal(await result.text(), "shell:" + url("app.js"));
});

test("offline media requests support Safari probes, seeks, suffixes and invalid ranges", async () => {
  const sw = worker();
  await sw.install();
  for (const path of ["audio/rx-02.mp3", "print/asking-for-help-study-A4.pdf"]) {
    const full = "shell:" + url(path);
    for (const [range, start, end] of [["0-1", 0, 1], ["4-", 4, full.length - 1],
      ["-3", full.length - 3, full.length - 1], ["2-99999", 2, full.length - 1]]) {
      const { result } = await sw.request(path, { headers: { Range: "bytes=" + range } });
      assert.equal(result.status, 206);
      assert.equal(result.headers.get("Content-Range"), `bytes ${start}-${end}/${full.length}`);
      assert.equal(result.headers.get("Content-Length"), String(end - start + 1));
      assert.equal(await result.text(), full.slice(start, end + 1));
    }
    for (const range of ["5-1", "-0", "99999-"]) {
      const { result } = await sw.request(path, { headers: { range: "bytes=" + range } });
      assert.equal(result.status, 416);
      assert.equal(result.headers.get("Content-Range"), "bytes */" + full.length);
    }
    assert.equal(await (await sw.request(path)).result.text(), full);
  }
});
