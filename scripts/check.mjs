// Fast check for a no-build static app: the scripts parse, content.json is
// well formed, and every file the service worker precaches exists.
// Run from the repo root with Node 18+.
import { readFileSync, existsSync } from "node:fs";
import { posix } from "node:path";
import { execFileSync } from "node:child_process";
import { accountConfigProblem, connectFor } from "./account-rules.mjs";

const fail = (msg) => { console.error(`check failed: ${msg}`); process.exit(1); };

// The app's modules load as ES modules; sw.js is a classic service worker script.
const MODULES = ["app.js", "notebook.js", "walk.js", "wall.js", "backup.js", "daily.js", "placement.js", "reflex.js", "account.js", "account-view.js", "account-config.js",
  "practice/storage.js", "practice/voice.js", "practice/playback.js", "practice/trial.js", "practice/speak.js", "practice/conversations.js", "practice/rehearsal.js"];
for (const [f, args] of [...MODULES.map((m) => [m, ["--input-type=module"]]), ["sw.js", []]]) {
  try { execFileSync(process.execPath, ["--check", ...args], { input: readFileSync(f), stdio: ["pipe", "pipe", "pipe"] }); }
  catch (e) { fail(`${f} does not parse\n${e.stderr}`); }
}

let data;
try { data = JSON.parse(readFileSync("content.json", "utf8")); }
catch (e) { fail(`content.json is not valid JSON: ${e.message}`); }
if (!Array.isArray(data.batches)) fail("content.json has no batches array");

const seen = new Set();
for (const b of data.batches) {
  if (!b.id || !b.title || !b.can || !b.icon) fail(`a batch is missing id, title, can or icon`);
  if (!["speak", "listen"].includes(b.list)) fail(`batch ${b.id}: list must be "speak" or "listen"`);
  if (seen.has(b.id)) fail(`duplicate batch id ${b.id}`);
  seen.add(b.id);
  if (!Array.isArray(b.items)) fail(`batch ${b.id} has no items array`);
  for (const it of b.items) {
    for (const k of ["id", "romaji", "english", "ja"]) if (!it[k]) fail(`item ${it.id || "?"} in ${b.id} is missing ${k}`);
    if (seen.has(it.id)) fail(`duplicate id ${it.id}`);
    seen.add(it.id);
  }
}

const shell = readFileSync("sw.js", "utf8").match(/const SHELL = (\[[^\]]*\])/);
if (!shell) fail("could not find the SHELL list in sw.js");
const media = readFileSync("sw.js", "utf8").match(/const MEDIA = (\[[^\]]*\])/);
if (!media) fail("could not find the MEDIA list in sw.js");
const shellFiles = [...JSON.parse(shell[1]), ...JSON.parse(media[1])];
for (const file of MODULES) if (!shellFiles.includes(file)) fail(`${file} is missing from the offline shell`);
for (const f of shellFiles) if (f !== "./" && !existsSync(f)) fail(`sw.js precaches ${f}, which does not exist`);
for (const m of MODULES) for (const [, f] of readFileSync(m, "utf8").matchAll(/from\s*["']\.\/([^"']+)["']/g)) if (!shellFiles.includes(posix.join(posix.dirname(m), f))) fail(`${m} imports ${f}, but sw.js does not precache it`);

// The Pages workflow copies an explicit file list into the site: every precached file must be in it.
const wf = readFileSync(".github/workflows/pages.yml", "utf8").match(/cp -R ([^\n]*) _site\//);
if (!wf) fail("could not find the site copy step in .github/workflows/pages.yml");
const staged = wf[1].trim().split(/\s+/);
for (const f of shellFiles) if (f !== "./" && !staged.includes(f.split("/")[0])) fail(`sw.js precaches ${f}, but the Pages workflow does not copy it into the site`);

// Accounts: account-config.js holds nothing, or a Supabase project and its publishable key;
// the CSP lets the page call that project and nothing else; only account.js calls it.
const cfgSrc = readFileSync("account-config.js", "utf8");
const cfgVal = (name) => (cfgSrc.match(new RegExp(`export const ${name} = "([^"]*)";`)) || [])[1];
const [accountUrl, accountKey] = [cfgVal("ACCOUNT_URL"), cfgVal("ACCOUNT_KEY")];
if (accountUrl === undefined || accountKey === undefined) fail("account-config.js must export ACCOUNT_URL and ACCOUNT_KEY as plain strings");
const cfgProblem = accountConfigProblem(accountUrl, accountKey);
if (cfgProblem) fail(cfgProblem);
const html = readFileSync("index.html", "utf8");
const connect = (html.match(/connect-src ([^;"]+)/) || [])[1];
if (!connect) fail("index.html has no Content-Security-Policy connect-src");
if (connect.trim() !== connectFor(accountUrl)) fail(`index.html CSP connect-src is "${connect.trim()}", expected "${connectFor(accountUrl)}" (scripts/set-account.mjs keeps them in step)`);
for (const f of MODULES) {
  const src = readFileSync(f, "utf8");
  if (f !== "account-config.js" && /supabase\.co/.test(src)) fail(`${f} names a Supabase address: only account-config.js may`);
  if (f !== "account.js" && /\/(auth|rest)\/v1\//.test(src)) fail(`${f} calls the backend: only account.js may`);
  if (f !== "account-view.js" && /from\s*["']\.\/account-config\.js["']/.test(src)) fail(`${f} imports account-config.js: only account-view.js may`);
}

console.log(`ok: scripts parse, ${data.batches.length} batches / ${seen.size - data.batches.length} items, service worker shell complete and published, accounts ${accountUrl ? "on" : "off"}`);
