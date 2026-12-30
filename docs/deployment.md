---
owns:
  - sw.js
  - tests/service-worker.test.mjs
  - .github/**
status: current
---

# Deployment

## Targets

GitHub Pages, published by the `Pages` GitHub Actions workflow (`.github/workflows/pages.yml`; the repo's Pages source is set to "GitHub Actions"). The public URL is in `docs/docsic.json` (`release.url`). The repo is public, so its source is readable by anyone, but only the app files are on the site.

## Build

No compile step. The workflow's build job runs the fast check (`node scripts/check.mjs`), runs the unit tests, copies the app shell, lesson data, modules (including `notebook.js`, `walk.js` and `wall.js`), icons, `audio/`, `practice/` and `print/` into `_site/` and uploads it; docs, scripts and repo tooling are not published. A merge to `main` is the release: the deploy job publishes that artifact and the site updates within a minute or two. A manual run (`workflow_dispatch`) redeploys main.

A new file the app loads must be added to that copy step. The fast check fails when a file `sw.js` precaches is missing from it, and when a module imports a file `sw.js` does not precache.

## How updates reach learners

An installed app picks up new code and [phrases](frontend.md#content) the next time it opens online. Ordinary changes need no cache version bump. The service worker (`sw.js`) precaches the shell on install and handles only GET requests within its registration scope. It tries the network first, revalidates with `no-cache` and saves only 200 responses.

GitHub Pages projects on the same origin share CacheStorage. This worker reads and writes only `nihongo-v17`. On activation it deletes only earlier numbered `nihongo-vN` shells. It leaves newer versions, similarly named caches and other apps’ files alone.

If the network fails or takes longer than 2.5 seconds, the worker looks up the requested URL in its own cache, ignoring the query string. Only a navigation miss can fall back to that cache’s `index.html`.

The shell includes both practice pages and the bundled listening pack. During install the worker also tries to cache the MP3s and PDFs listed in `MEDIA` in groups of six. A missing media file does not block installation. Other recordings are cached on demand. After a version bump, a recording cached only in the previous version needs another online fetch before it can play offline. Ordinary practice can try the [device voice](frontend.md#audio) when a recording is missing. The glossary uses cached lesson data, while [Hands-free](frontend.md#notebook-and-hands-free) needs a connection for uncached recordings.

Learner progress is in each device's `localStorage` and is untouched by deploys. A change to the saved state's shape must keep reading older saves (the loader merges saved state over defaults).

## Environment

No env vars or secrets. The account backend is the owner's shared Supabase project (repo `syoon291/backend`); its address and publishable key are public and live in `account-config.js` ([accounts.md](accounts.md)). Pointing the app elsewhere, or turning accounts off, is `scripts/set-account.mjs` in a PR. Each learner's progress on the device is untouched by deploys; their account copy follows the backend's own backups.

## CI/CD

The `Pages` workflow is the only CI. On a pull request it runs the build job (check, unit tests, site artifact) without deploying, so a broken check shows on the PR. On `main` it builds and deploys; a deploy in progress is never cancelled by a newer push.

[Back to Architecture](architecture.md)
