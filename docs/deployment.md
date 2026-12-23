---
owns:
  - sw.js
  - .github/**
status: current
---

# Deployment

## Targets

GitHub Pages, published by the `Pages` GitHub Actions workflow (`.github/workflows/pages.yml`; the repo's Pages source is set to "GitHub Actions"). The public URL is in `docs/docsic.json` (`release.url`). The repo is public, so its source is readable by anyone, but only the app files are on the site.

## Build

No compile step. The workflow's build job runs the fast check (`node scripts/check.mjs`), runs the unit tests, copies the app shell, lesson data, modules (including `notebook.js` and `walk.js`), icons and `audio/` into `_site/` and uploads it; docs, scripts and repo tooling are not published. A merge to `main` is the release: the deploy job publishes that artifact and the site updates within a minute or two. A manual run (`workflow_dispatch`) redeploys main.

A new file the app loads must be added to that copy step. The fast check fails when a file `sw.js` precaches is missing from it, and when a module imports a file `sw.js` does not precache.

## How updates reach learners

The service worker (`sw.js`) caches the app shell on install and then serves every same-origin GET **network first** (revalidated with `no-cache`, so Pages' max-age never serves stale code), caching only 200 responses and falling back to the cache when offline or when the network takes longer than 2.5 s. So:

- An installed app picks up new code and phrases the next time it opens online; no cache-name bump is needed for ordinary changes.
- Offline, only navigations fall back to `index.html`. A missing MP3 fails as a resource so the app can try the [device voice](frontend.md#audio). Pages publishes the restaurant recordings alongside the rest of `audio/`; recordings are **not** precached with the shell. Only previously fetched 200 responses can be replayed from cache.
- Changing the cache name (`CACHE` in `sw.js`) makes the next activation delete every older cache. The Notebook and Hands-free update precaches both modules in `nihongo-v14`. The glossary uses cached lesson data, but [Hands-free](frontend.md#notebook-and-hands-free) needs a connection for uncached recordings.

`content.json` is also fetched with `no-cache` by the app itself, so phrase changes are never held back by the HTTP cache.

Learner progress is in each device's `localStorage` and is untouched by deploys. A change to the saved state's shape must keep reading older saves (the loader merges saved state over defaults).

## Environment

No env vars or secrets. The account backend is the owner's shared Supabase project (repo `syoon291/backend`); its address and publishable key are public and live in `account-config.js` ([accounts.md](accounts.md)). Pointing the app elsewhere, or turning accounts off, is `scripts/set-account.mjs` in a PR. Each learner's progress on the device is untouched by deploys; their account copy follows the backend's own backups.

## CI/CD

The `Pages` workflow is the only CI. On a pull request it runs the build job (check, unit tests, site artifact) without deploying, so a broken check shows on the PR. On `main` it builds and deploys; a deploy in progress is never cancelled by a newer push.

[Back to Architecture](architecture.md)
