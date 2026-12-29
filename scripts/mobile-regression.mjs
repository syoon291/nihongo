// Headless Chromium mobile regression harness for Nihongo Ears.
// Covers:
//   (a) Notebook create/edit/reload persistence + 320x568 & 390x844 (light/dark) layout checks
//   (b) localStorage QuotaExceededError failure & recovery (notebook create/edit + app progress)
//   (c) Network-isolated offline reload via real sw.js (without weakening https-only auto-register)
//   (d) Synthetic account switching with mocked Supabase origin only (zero real network/credentials)
//
// Usage:
//   PLAYWRIGHT_MODULE=... [PHONE_QA_MODULE=...] node scripts/mobile-regression.mjs
// Reports/screenshots (if PHONE_QA_MODULE is provided) are written ONLY to a temp directory
// outside the repository via mkdtempSync.

import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { ACCOUNT_URL } from "../account-config.js";

const REPO_ROOT = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const SUPABASE_ORIGIN = ACCOUNT_URL ? new URL(ACCOUNT_URL).origin : "";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".mp3": "audio/mpeg",
};

function loadPlaywright() {
  const req = createRequire(import.meta.url);
  if (process.env.PLAYWRIGHT_MODULE) return req(process.env.PLAYWRIGHT_MODULE);
  for (const mod of ["playwright", "playwright-core"]) {
    try { return req(mod); } catch {}
  }
  throw new Error("Playwright not found. Install playwright or set PLAYWRIGHT_MODULE.");
}

// Serve only files included in the Pages build, never the checkout or its metadata.
const published = new Set(("index.html app.js notebook.js walk.js backup.js daily.js placement.js reflex.js " +
  "account.js account-view.js account-config.js styles.css sw.js content.json manifest.webmanifest").split(" "));

async function startStaticServer(root) {
  let blockAll = false;
  const server = createServer((req, res) => {
    if (blockAll) {
      res.destroy();
      return;
    }
    try {
      const name = decodeURIComponent(new URL(req.url, "http://127.0.0.1").pathname).slice(1) || "index.html";
      if (!published.has(name) && !/^(?:audio\/[\w.-]+\.mp3|icons\/[\w.-]+\.(?:svg|png))$/.test(name)) {
        throw new Error("unpublished");
      }
      const file = join(root, name);
      if (realpathSync(file) !== file) throw new Error("symlink");
      const bytes = readFileSync(file);
      res.writeHead(200, { "Content-Type": MIME[extname(file)] || "application/octet-stream" });
      res.end(bytes);
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  });
  await new Promise((ready, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", ready);
  });
  const { port } = server.address();
  return {
    url: `http://127.0.0.1:${port}/`,
    origin: `http://127.0.0.1:${port}`,
    setBlockAll(v) { blockAll = v; },
    close: () => new Promise((r) => server.close(r)),
  };
}

async function runPhoneQaMatrix(url) {
  const qaModPath = process.env.PHONE_QA_MODULE;
  if (!qaModPath) return { skipped: true };
  const { runMobileQa } = await import(pathToFileURL(resolve(qaModPath)).href);
  const outDir = mkdtempSync(join(tmpdir(), "nihongo-mobile-qa-"));
  const summary = await runMobileQa({
    url,
    sourceRoot: REPO_ROOT,
    outDir,
    viewports: [
      { name: "320x568", width: 320, height: 568 },
      { name: "390x844", width: 390, height: 844 },
    ],
    themes: ["light", "dark"],
    routes: [
      { name: "today", path: "/", readySelector: ".hero" },
      {
        name: "practice-lessons",
        path: "/",
        readySelector: ".hero",
        interact: async (page) => {
          await page.click('button[data-tab="learn"]');
          await page.waitForSelector(".lessons");
          await page.locator(".lessons .quiz").first().scrollIntoViewIfNeeded();
        },
      },
      {
        name: "reallife",
        path: "/",
        readySelector: ".hero",
        interact: async (page) => {
          await page.click('button[data-tab="life"]');
          await page.waitForSelector(".bailout-card");
        },
      },
      {
        name: "words",
        path: "/",
        readySelector: ".hero",
        interact: async (page) => {
          await page.click('button[data-tab="learn"]');
          await page.click('button[data-go="words"]');
          await page.waitForSelector("[data-word-search]");
        },
      },
      {
        name: "settings",
        path: "/",
        readySelector: ".hero",
        interact: async (page) => {
          await page.click("#open-settings");
          await page.waitForSelector("#account");
          await page.click("#account > summary");
        },
      },
      {
        name: "daily",
        path: "/",
        readySelector: ".hero",
        interact: async (page) => {
          await page.click("button[data-daily]");
          await page.waitForSelector(".flash");
        },
      },
      {
        name: "walk",
        path: "/",
        readySelector: ".hero",
        interact: async (page) => {
          await page.click('button[data-tab="learn"]');
          await page.click("button[data-walk]");
          await page.waitForSelector("dialog.study-sheet[open]");
        },
      },
      {
        name: "notebook-edit-reload",
        path: "/",
        readySelector: ".hero",
        interact: async (page) => {
          await page.evaluate(() => localStorage.removeItem("nihongo.notebook.v1"));
          await page.click('button[data-book=""]');
          await page.waitForSelector("dialog.study-sheet[open]");
          await page.fill("#study-input", "Synthetic note initial text");
          await page.click('dialog.study-sheet button[value="note"]');
          await page.waitForSelector(".book-list article");

          // Edit the created note in place
          await page.click(".book-list article details > summary");
          const editBox = page.locator(".book-list article details textarea");
          await editBox.fill("Synthetic note edited text persisted across reload");
          await page.click(".book-list article button[data-edit]");
          await page.waitForFunction(() =>
            document.querySelector(".book-list article > p")?.textContent === "Synthetic note edited text persisted across reload"
          );

          // Reload page and confirm persisted edited note renders cleanly
          await page.reload({ waitUntil: "networkidle" });
          await page.waitForSelector(".hero");
          await page.click('button[data-book=""]');
          await page.waitForSelector(".book-list article");
          const persisted = await page.textContent(".book-list article > p");
          if (persisted !== "Synthetic note edited text persisted across reload") {
            throw new Error(`Notebook reload mismatch: got ${JSON.stringify(persisted)}`);
          }
        },
      },
    ],
  });
  return { skipped: false, outDir, summary };
}

async function runStorageQuotaRecovery(browser, baseUrl, allowedOrigin) {
  const ctx = await browser.newContext({
    viewport: { width: 320, height: 568 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  const pageErrors = [];
  try {
    await ctx.route("**/*", (route) => {
      const u = route.request().url();
      if (u.startsWith("data:") || u.startsWith("blob:") || new URL(u).origin === allowedOrigin) return route.continue();
      return route.abort("blockedbyclient");
    });
    const page = await ctx.newPage();
    page.on("pageerror", (err) => pageErrors.push(String(err)));
    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForSelector(".hero");

    // Helper to toggle QuotaExceededError on Storage.prototype.setItem
    await page.evaluate(() => {
      const orig = Storage.prototype.setItem;
      window.__origSetItem = orig;
      window.__quotaFull = false;
      Storage.prototype.setItem = function (...args) {
        if (window.__quotaFull) throw new DOMException("Quota exceeded", "QuotaExceededError");
        return orig.apply(this, args);
      };
    });

    // 1. Notebook create fails under QuotaExceededError -> keeps draft & shows clear error -> recovers
    await page.click('button[data-book=""]');
    await page.waitForSelector("dialog.study-sheet[open]");
    await page.evaluate(() => { window.__quotaFull = true; });
    await page.fill("#study-input", "Draft saved after quota recovery");
    await page.click('dialog.study-sheet button[value="note"]');
    const createErr = await page.textContent('dialog.study-sheet [role="status"]');
    assert.match(createErr || "", /Could not save/);
    assert.equal(await page.getAttribute('dialog.study-sheet [role="status"]', "class"), "bad");
    assert.equal(await page.inputValue("#study-input"), "Draft saved after quota recovery", "draft preserved on create failure");

    // Recover and retry save
    await page.evaluate(() => { window.__quotaFull = false; });
    await page.click('dialog.study-sheet button[value="note"]');
    await page.waitForSelector(".book-list article");
    assert.equal(await page.textContent(".book-list article > p"), "Draft saved after quota recovery");
    assert.equal(await page.getAttribute('dialog.study-sheet [role="status"]', "class"), "");

    // 2. Notebook edit fails under QuotaExceededError -> keeps open edit textarea -> recovers
    await page.click(".book-list article details > summary");
    await page.fill(".book-list article details textarea", "Edited draft after quota recovery");
    await page.evaluate(() => { window.__quotaFull = true; });
    await page.click(".book-list article button[data-edit]");
    const editErr = await page.textContent('dialog.study-sheet [role="status"]');
    assert.match(editErr || "", /Could not update the notebook/);
    assert.equal(await page.getAttribute('dialog.study-sheet [role="status"]', "class"), "bad");
    assert.equal(await page.inputValue(".book-list article details textarea"), "Edited draft after quota recovery", "edit draft preserved");
    assert.equal(await page.textContent(".book-list article > p"), "Draft saved after quota recovery", "prior saved note intact");

    // Recover and retry edit -> persists across reload
    await page.evaluate(() => { window.__quotaFull = false; });
    await page.click(".book-list article button[data-edit]");
    await page.waitForFunction(() =>
      document.querySelector(".book-list article > p")?.textContent === "Edited draft after quota recovery"
    );
    await page.click("dialog.study-sheet [data-close]");

    // 3. App progress write fails under QuotaExceededError -> error toast is NOT overwritten by success toast -> recovers
    await page.click('button[data-tab="life"]');
    await page.waitForSelector("form[data-catch]");
    await page.evaluate(() => { window.__quotaFull = true; });
    await page.fill("#c-r", "quota-catch-word");
    await page.fill("#c-e", "recovered meaning");
    await page.click('form[data-catch] button[type="submit"]');
    const toastText = await page.textContent(".toast");
    assert.match(toastText || "", /Couldn't save/, "error toast must not be overwritten by success toast");
    assert.match((await page.textContent("main")) || "", /quota-catch-word/, "in-memory state stays visible");

    // Recover storage and trigger save via Review it -> persists both caught word and review card across reload
    await page.evaluate(() => { window.__quotaFull = false; });
    await page.click("button[data-catch-review]");
    await page.waitForFunction(() => (document.querySelector(".toast")?.textContent || "").includes("Added to review"));

    await page.reload({ waitUntil: "networkidle" });
    await page.click('button[data-tab="life"]');
    assert.match((await page.textContent("main")) || "", /quota-catch-word/);
    await page.click('button[data-tab="home"]');
    await page.click('button[data-book=""]');
    assert.equal(await page.textContent(".book-list article > p"), "Edited draft after quota recovery");
    assert.deepEqual(pageErrors, []);
    return { ok: true };
  } finally {
    await ctx.close();
  }
}

async function runOfflineReloadTest(browser, server) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
    serviceWorkers: "allow",
  });
  const pageErrors = [];
  try {
    await ctx.route("**/*", (route) => {
      const u = route.request().url();
      if (u.startsWith("data:") || u.startsWith("blob:") || new URL(u).origin === server.origin) return route.continue();
      return route.abort("blockedbyclient");
    });
    const page = await ctx.newPage();
    page.on("pageerror", (err) => pageErrors.push(String(err)));
    await page.goto(server.url, { waitUntil: "networkidle" });
    await page.waitForSelector(".hero");

    // Verify production rule: on http:// loopback, app.js does NOT auto-register sw.js
    const autoRegs = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length);
    assert.equal(autoRegs, 0, "app.js must not auto-register sw.js on non-https origins");

    // Register sw.js explicitly in this test to verify real SW precaching and offline reload
    await page.evaluate(async () => {
      await navigator.serviceWorker.register("sw.js");
      await navigator.serviceWorker.ready;
    });
    await page.reload({ waitUntil: "networkidle" });
    await page.waitForSelector(".hero");

    const swCheck = await page.evaluate(async () => ({
      controlled: !!navigator.serviceWorker.controller,
      caches: await caches.keys(),
    }));
    assert.equal(swCheck.controlled, true, "page should be controlled by sw.js after reload");
    assert.ok(swCheck.caches.some((k) => k.startsWith("nihongo-")), `expected nihongo cache, got ${swCheck.caches}`);

    // Save a synthetic note before going offline
    await page.click('button[data-book=""]');
    await page.waitForSelector("dialog.study-sheet[open]");
    await page.fill("#study-input", "Offline survival note");
    await page.click('dialog.study-sheet button[value="note"]');
    await page.waitForSelector(".book-list article");
    await page.click("dialog.study-sheet [data-close]");

    // Cut both Chromium network and loopback server completely
    await ctx.setOffline(true);
    server.setBlockAll(true);

    // Reload completely offline -> served from sw.js cache
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector(".hero");
    const heroText = await page.textContent(".hero");
    assert.ok((heroText || "").trim().length > 0);
    assert.doesNotMatch((await page.textContent("main")) || "", /Couldn't load the phrases/);

    // Verify saved note + offline lesson lookup work while offline
    await page.click('button[data-book=""]');
    await page.waitForSelector(".book-list article");
    assert.equal(await page.textContent(".book-list article > p"), "Offline survival note");
    await page.fill("#study-input", "What does sumimasen mean?");
    await page.click('dialog.study-sheet button[value="question"]');
    await page.waitForFunction(() => /From your lessons/.test(document.querySelector('dialog.study-sheet [role="status"]')?.textContent || ""));

    // Verify uncached audio recording fails cleanly offline (not silently returning index.html)
    const uncachedAudioOk = await page.evaluate(async () => {
      try {
        const res = await fetch("audio/b1-01.mp3");
        return res.ok;
      } catch {
        return false;
      }
    });
    assert.equal(uncachedAudioOk, false, "uncached audio must fail cleanly offline");
    assert.deepEqual(pageErrors, []);
    return { ok: true, caches: swCheck.caches };
  } finally {
    server.setBlockAll(false);
    await ctx.close();
  }
}

async function runAccountSwitchIsolationTest(browser, baseUrl, appOrigin) {
  assert.ok(SUPABASE_ORIGIN, "account-config.js must configure an origin for account switching tests");
  const users = {
    "synth-a@example.test": {
      id: "synth-user-a",
      email: "synth-a@example.test",
      token: "synth-jwt-a",
      rows: new Map([
        ["cards\u0000b1-01", { store: "cards", key: "b1-01", data: { reps: 3, best: 3, ease: 2.5, interval: 6, due: "2026-12-30", lapses: 0, learnedAt: "2026-12-01", at: 1796169600000 }, edited_at: "2026-12-02T00:00:00.000Z", deleted: false }],
        ["catches\u0000101", { store: "catches", key: "101", data: { id: 101, romaji: "alpha-synthetic-word", english: "alpha meaning", note: "acct-a", day: "2026-12-02", inReview: false, at: 1796169600000 }, edited_at: "2026-12-02T00:00:00.000Z", deleted: false }],
        ["settings\u0000settings", { store: "settings", key: "settings", data: { newPerDay: 14, direction: "speak", rate: 0.9 }, edited_at: "2026-12-02T00:00:00.000Z", deleted: false }],
      ]),
    },
    "synth-b@example.test": {
      id: "synth-user-b",
      email: "synth-b@example.test",
      token: "synth-jwt-b",
      rows: new Map([
        ["cards\u0000b2-01", { store: "cards", key: "b2-01", data: { reps: 2, best: 2, ease: 2.5, interval: 4, due: "2026-12-30", lapses: 0, learnedAt: "2026-12-03", at: 1796256000000 }, edited_at: "2026-12-03T00:00:00.000Z", deleted: false }],
        ["catches\u0000202", { store: "catches", key: "202", data: { id: 202, romaji: "beta-synthetic-word", english: "beta meaning", note: "acct-b", day: "2026-12-03", inReview: false, at: 1796256000000 }, edited_at: "2026-12-03T00:00:00.000Z", deleted: false }],
        ["settings\u0000settings", { store: "settings", key: "settings", data: { newPerDay: 9, direction: "listen", rate: 0.7 }, edited_at: "2026-12-03T00:00:00.000Z", deleted: false }],
      ]),
    },
  };
  const byToken = new Map(Object.values(users).map((u) => [`Bearer ${u.token}`, u]));
  const pushLog = [];

  async function installRoutes(ctx) {
    await ctx.route("**/*", async (route) => {
      const req = route.request();
      const rawUrl = req.url();
      if (rawUrl.startsWith("data:") || rawUrl.startsWith("blob:")) return route.continue();
      const u = new URL(rawUrl);
      if (u.origin === appOrigin) return route.continue();
      if (u.origin !== SUPABASE_ORIGIN) return route.abort("blockedbyclient");

      const json = (status, body) => route.fulfill({
        status,
        contentType: "application/json",
        body: JSON.stringify(body),
      });
      if (u.pathname === "/auth/v1/otp") return json(200, {});
      if (u.pathname === "/auth/v1/verify") {
        const body = JSON.parse(req.postData() || "{}");
        const user = users[body.email];
        if (!user) return json(422, { error_code: "otp_disabled", msg: "Signups not allowed" });
        return json(200, { access_token: user.token, refresh_token: `ref-${user.id}`, expires_in: 3600, user: { id: user.id, email: user.email } });
      }
      if (u.pathname === "/auth/v1/logout") return route.fulfill({ status: 204, body: "" });
      const headers = req.headers();
      const user = byToken.get(headers.authorization);
      if (!user) return json(401, { message: "unauthorized" });
      if (u.pathname === "/rest/v1/records") {
        return json(200, [...user.rows.values()]);
      }
      if (u.pathname === "/rest/v1/rpc/push") {
        const rows = JSON.parse(req.postData() || "{}").rows || [];
        pushLog.push({ userId: user.id, rows });
        for (const r of rows) user.rows.set(`${r.store}\u0000${r.key}`, r);
        return json(200, rows.length);
      }
      return json(404, { message: "not found" });
    });
  }

  async function signIn(page, email, code) {
    await page.click("#open-settings");
    await page.waitForSelector("#account");
    const isOpen = await page.evaluate(() => document.getElementById("account")?.open);
    if (!isOpen) await page.click("#account > summary");
    await page.fill("#account-email", email);
    await page.check("#account-ok");
    await page.click('form[data-account-form="email"] button[type="submit"]');
    await page.waitForSelector("#account-code");
    await page.fill("#account-code", code);
    await page.click('form[data-account-form="code"] button[type="submit"]');
    await page.waitForSelector('button[data-account="signout"]');
  }

  // Device 1: Sign in Account A -> save notebook note -> sign out without erase -> sign in Account B -> verify block & reload -> erase -> verify Account B only
  const ctx1 = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  const pageErrors = [];
  try {
    await installRoutes(ctx1);
    const page = await ctx1.newPage();
    page.on("pageerror", (err) => pageErrors.push(String(err)));

    const dialogPlan = [];
    page.on("dialog", async (dialog) => {
      const accept = dialogPlan.length ? dialogPlan.shift() : false;
      if (accept) await dialog.accept();
      else await dialog.dismiss();
    });

    await page.goto(baseUrl, { waitUntil: "networkidle" });
    await page.waitForSelector(".hero");

    // 1. Sign in synthetic Account A and add a local mutation so sign-out pushes to Account A only
    await signIn(page, "synth-a@example.test", "123456");
    await page.click('button[data-tab="life"]');
    assert.match((await page.textContent("main")) || "", /alpha-synthetic-word/);
    await page.fill("#c-r", "alpha-local-only-catch");
    await page.fill("#c-e", "synced to A only");
    await page.click('form[data-catch] button[type="submit"]');
    await page.waitForFunction(() => (document.querySelector("main")?.textContent || "").includes("alpha-local-only-catch"));

    // Create a local notebook note while signed in as Account A
    await page.click('button[data-tab="home"]');
    await page.click('button[data-book=""]');
    await page.fill("#study-input", "Account A device notebook note");
    await page.click('dialog.study-sheet button[value="note"]');
    await page.waitForSelector(".book-list article");
    await page.click("dialog.study-sheet [data-close]");

    // 2. Sign out of Account A WITHOUT erasing local progress
    await page.click("#open-settings");
    dialogPlan.push(true, false);
    await page.click('button[data-account="signout"]');
    await page.waitForSelector("#account-email");

    // 3. Sign in synthetic Account B -> must block syncing Account A's progress
    await signIn(page, "synth-b@example.test", "654321");
    await page.waitForSelector('button[data-account="erase"]');
    assert.equal(pushLog.filter((x) => x.userId === "synth-user-b").length, 0, "Account A data must not push to Account B");

    // Reload and open Settings: Account panel must automatically stay OPEN because signed-in user != owner
    await page.reload({ waitUntil: "networkidle" });
    await page.click("#open-settings");
    await page.waitForSelector("#account");
    const panelOpenAfterReload = await page.evaluate(() => document.getElementById("account")?.open);
    assert.equal(panelOpenAfterReload, true, "Account panel must stay open on cross-account mismatch after reload");

    // 4. Erase this phone's progress for Account B -> pulls ONLY Account B state
    dialogPlan.push(true);
    await page.click('button[data-account="erase"]');
    await page.waitForSelector('button[data-account="sync"]');

    await page.waitForFunction(() => JSON.parse(localStorage.getItem("nihongo.v1") || "{}").cards?.["b2-01"]);
    const localState = await page.evaluate(() => JSON.parse(localStorage.getItem("nihongo.v1") || "{}"));
    assert.equal(localState.cards?.["b1-01"], undefined, "Account A card must not leak into localStorage");
    assert.ok(localState.cards?.["b2-01"], "Account B card must be present");
    assert.deepEqual((localState.catches || []).map((c) => c.romaji), ["beta-synthetic-word"]);
    assert.equal(localState.settings?.newPerDay, 9);

    await page.click('button[data-tab="life"]');
    const lifeText = (await page.textContent("main")) || "";
    assert.match(lifeText, /beta-synthetic-word/);
    assert.doesNotMatch(lifeText, /alpha-synthetic-word/);

    // The notebook is shared by this browser profile and is outside progress sync.
    await page.click('button[data-tab="home"]');
    await page.click('button[data-book=""]');
    await page.waitForSelector(".book-list article");
    assert.match(await page.textContent("dialog.study-sheet"), /Account A device notebook note/);

    assert.ok(pushLog.some((x) => x.userId === "synth-user-a"), "Account A mutation should push to Account A on sign-out");
    assert.equal(pushLog.filter((x) => x.userId === "synth-user-b").length, 0, "Account A data must not push to Account B");
    assert.equal(users["synth-b@example.test"].rows.has("cards\u0000b1-01"), false);
    assert.equal(users["synth-b@example.test"].rows.has("catches\u0000101"), false);
    for (const row of users["synth-b@example.test"].rows.values()) {
      assert.doesNotMatch(JSON.stringify(row), /alpha-local-only-catch|alpha-synthetic-word/);
    }
    for (const p of pushLog) {
      for (const row of p.rows) assert.notEqual(row.store, "notebook");
    }
    assert.deepEqual(pageErrors, []);
  } finally {
    await ctx1.close();
  }

  // Device 2 (clean browser profile): Sign in as Account B -> verify ZERO state, ZERO progress, ZERO notebook leakage from Account A
  const ctx2 = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    reducedMotion: "reduce",
    serviceWorkers: "block",
  });
  try {
    await installRoutes(ctx2);
    const page2 = await ctx2.newPage();
    await page2.goto(baseUrl, { waitUntil: "networkidle" });
    await page2.waitForSelector(".hero");
    await signIn(page2, "synth-b@example.test", "654321");

    await page2.click('button[data-tab="life"]');
    const lifeText2 = (await page2.textContent("main")) || "";
    assert.match(lifeText2, /beta-synthetic-word/);
    assert.doesNotMatch(lifeText2, /alpha-synthetic-word/);

    await page2.click('button[data-tab="home"]');
    await page2.click('button[data-book=""]');
    await page2.waitForSelector("dialog.study-sheet[open]");
    const bookText2 = (await page2.textContent("dialog.study-sheet")) || "";
    assert.doesNotMatch(bookText2, /Account A device notebook note/, "Device 1 notebook must never travel to another profile");
    assert.match(bookText2, /0 open · 0 saved/);
  } finally {
    await ctx2.close();
  }

  return { ok: true, pushCalls: pushLog.length };
}

const { chromium } = loadPlaywright();
const server = await startStaticServer(REPO_ROOT);
let browser;
try {
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || "chrome",
    headless: true,
  });
  const phoneQa = await runPhoneQaMatrix(server.url);
  if (!phoneQa.skipped && !phoneQa.summary.ok) {
    console.error("phone-qa failures:", JSON.stringify(phoneQa.summary.results.filter((r) => !r.ok), null, 2));
    throw new Error(`phone-qa failed: ${phoneQa.summary.failed}/${phoneQa.summary.total}`);
  }
  const quota = await runStorageQuotaRecovery(browser, server.url, server.origin);
  const offline = await runOfflineReloadTest(browser, server);
  const accountSwitch = await runAccountSwitchIsolationTest(browser, server.url, server.origin);

  console.log(JSON.stringify({
    ok: true,
    phoneQa: phoneQa.skipped
      ? { skipped: true }
      : { ok: phoneQa.summary.ok, passed: phoneQa.summary.passed, total: phoneQa.summary.total, outDir: phoneQa.outDir },
    quota,
    offline,
    accountSwitch,
  }, null, 2));
} finally {
  try { await browser?.close(); } finally { await server.close(); }
}
