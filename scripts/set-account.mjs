// Point Nihongo Ears at the owner's backend project: writes the project
// address and its publishable (public) key into account-config.js and puts the
// address in the Content Security Policy's connect-src in index.html, so the
// page may call that project and no other. Run from the repo root (backend
// repo: docs/deployment.md), then commit both files. With "off" instead of an
// address and key, it empties both and accounts are off.
//
//   node scripts/set-account.mjs https://<project-id>.supabase.co sb_publishable_...
//   node scripts/set-account.mjs off
//
// It refuses a secret key: only the publishable key may ever be in this repo.
import { readFileSync, writeFileSync } from "node:fs";
import { accountConfigProblem, connectFor } from "./account-rules.mjs";

const args = process.argv.slice(2);
const [url, key] = args[0] === "off" ? ["", ""] : args;
const problem = accountConfigProblem(url ?? "", key ?? "");
if ((args[0] !== "off" && (!url || !key)) || problem) {
  console.error(problem || "usage: node scripts/set-account.mjs https://<project-id>.supabase.co sb_publishable_...   (or: off)");
  process.exit(1);
}

const cfgPath = "account-config.js";
const cfg = readFileSync(cfgPath, "utf8");
const urlRe = /export const ACCOUNT_URL = "[^"]*";/, keyRe = /export const ACCOUNT_KEY = "[^"]*";/, cspRe = /connect-src [^;"]+/;
const html = readFileSync("index.html", "utf8");
// A pattern that no longer matches would silently change nothing: stop instead.
if (!urlRe.test(cfg) || !keyRe.test(cfg) || !cspRe.test(html)) {
  console.error("Nothing was changed: account-config.js or index.html no longer has the line this script edits (ACCOUNT_URL, ACCOUNT_KEY or the CSP connect-src). Update the script.");
  process.exit(1);
}
writeFileSync(cfgPath, cfg.replace(urlRe, `export const ACCOUNT_URL = ${JSON.stringify(url)};`).replace(keyRe, `export const ACCOUNT_KEY = ${JSON.stringify(key)};`));
writeFileSync("index.html", html.replace(cspRe, `connect-src ${connectFor(url)}`));
console.log(url ? `Nihongo Ears now signs in to ${url}. Run the check, then commit account-config.js and index.html.` : "Accounts are off. Run the check, then commit account-config.js and index.html.");
