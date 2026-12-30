---
owns:
  - index.html
  - manifest.webmanifest
status: current
---

# Nihongo Ears - Architecture

## Overview

Nihongo Ears is a personal Japanese speaking and listening trainer: an installable, offline-capable web app (PWA) built for a phone. Everything the learner sees is romaji; audio uses MP3 recordings with a Japanese text-to-speech fallback. Phrases ship in a JSON file, and progress is kept in the browser on the device. Signing in (optional, invite only) also keeps it in the learner's account on the owner's shared backend, synced record by record ([accounts.md](accounts.md)). Pages publishes selected static files without a compile step.

## System Overview

| Surface | Path | Role |
|---------|------|------|
| Page shell | `index.html` | Header (streak pill, Settings button with its problem dot), the single `<main>` view the app renders into, the three-tab bottom bar (Today, Practice, Real life), PWA meta tags |
| App logic | `app.js` | Loads phrases, keeps progress, drives the voice, renders every section. See [frontend.md](frontend.md) |
| Daily rules | `daily.js`, `backup.js` | Pure modules (no DOM): spaced repetition, streak, the daily session builder, milestones and mission; progress defaults and backup validation. See [frontend.md](frontend.md#daily-session) |
| Practice | `placement.js`, `reflex.js` | Level tests, Blind Ear, counter drills, bailout lines and [restaurant practice](frontend.md#restaurant-practice) |
| Study tools | `notebook.js`, `walk.js`, `wall.js` | [Device-only notebook, lesson lookup and hands-free playback](frontend.md#notebook-and-hands-free), [phrase wall](frontend.md#phrase-wall) |
| Phrase content | `content.json`, `audio/` | Batches of phrases and their recordings. See [frontend.md](frontend.md#content) |
| Accounts | `account.js`, `account-view.js`, `account-config.js` | Email-code sign-in and progress sync with the owner's Supabase project. See [accounts.md](accounts.md) |
| Styles | `styles.css` | Color tokens (light + dark), layout, components. See [design-system.md](design-system.md) |
| Offline + install | `sw.js`, `manifest.webmanifest`, `icons/` | Service worker caches the app for offline use; the manifest and icons make it installable. See [deployment.md](deployment.md) |
| Repo checks | `scripts/check.mjs`, `tests/` | Fast sanity check (scripts parse, content well formed incl. every batch's icon, offline file list complete, account config and CSP rules) and unit tests (sync, daily rules, backup, service worker, contrast). Not published |

How they relate: `index.html` loads `styles.css` and `app.js` (as a module, which imports `daily.js`, `backup.js`, the practice modules and the account modules). On start, `app.js` fetches `content.json`, reads saved progress from `localStorage`, renders the Today tab, and registers `sw.js` when served over https. Everything after that happens in the browser.

## Repository Layout

```text
.
├── index.html             page shell + PWA meta
├── app.js                 the app (state, audio, views, events)
├── daily.js               daily session rules: schedule, streak, milestones (pure)
├── backup.js              state defaults + backup validation (pure)
├── account.js             sign-in calls + progress sync (pure, unit-tested)
├── account-view.js        the Account panel and automatic syncs
├── account-config.js      backend address + publishable key
├── placement.js           level tests
├── notebook.js            local questions, notes and tutor replies
├── walk.js                hands-free lesson playback
├── wall.js                everyday listening pairs and printable sheets
├── practice/              One more turn and Listening room
├── print/                 Study and Recall PDF sheets
├── reflex.js              listening and conversation drills
├── audio/                 recorded phrases
├── content.json           phrase batches
├── styles.css             design tokens + components
├── sw.js                  service worker (offline cache)
├── manifest.webmanifest   install metadata
├── icons/                 app icons (svg + png sizes)
├── scripts/               fast repo check, account config rules, set-account
├── tests/                 Node tests and Python voice exporter tests
├── docs/                  this documentation
├── AGENTS.md              agent orientation (CLAUDE.md links to it)
└── README.md              public face
```

## Tech Stack

- Plain HTML, CSS and JavaScript (ES modules), no framework, no dependencies, no bundler.
- HTML audio for recordings and the Web Speech API (`speechSynthesis`) for fallback.
- `localStorage` for all user data; JSON export/import for progress only.
- Supabase (sign-in + Postgres, Tokyo) over plain `fetch` for the optional account sync; no SDK.
- Service worker + web app manifest for offline use and "Add to Home Screen".
- GitHub Pages for hosting.

## Doc Index

| Doc | Scope |
|-----|-------|
| [Accounts](accounts.md) | Sign-in, what syncs, the merge, erase / delete / sign out |
| [Frontend](frontend.md) | Tabs and screens (Today hero, Practice hub, conversation and listening pages, phrase wall, word list, Settings), the daily session, streak, state shape, content format, audio, spaced repetition, backup |
| [Phone UI specification](DESIGN.md) | Palette, typography, motion and interaction constraints |
| [worklog/](worklog/) | Release notes by PR |
| [Design System](design-system.md) | Color tokens, type, components, voice of the copy |
| [Local voice comparison](voice-trial.md) | Compare supplied recordings or a cached Japanese voice against course audio without replacing a lesson |
| [Local Development](local-dev.md) | Running it locally, checking changes, gotchas (exact commands: `.claude/test-manifest.json`) |
| [Deployment](deployment.md) | GitHub Pages, the service worker cache, release behavior |
| [docsic.json](docsic.json) | Machine-read release facts (not a document) |
| [gate.json](gate.json) | Docs-gate config: files no doc needs to follow (not a document) |
| [plans/](plans/) | Dated history and plans; `done` ones are a record, not current truth (e.g. how the app was built) |

## Current Scope

A single learner, on one device or several through an account: one daily session that mixes due reviews and a few new phrases, a forgiving streak, "You can ..." milestones, a real-life mission, extra practice (lessons, review, shadowing, listening, a searchable word list), and catching new words heard in the wild. XP, badges and leaderboards are left out on purpose.

## Limitations

- Without signing in, progress never leaves the device unless the learner exports it; clearing site data or switching phones loses it without a backup.
- The [offline cache](deployment.md#how-updates-reach-learners) includes the listening pack and attempts to save selected recordings and PDFs. Without a cached recording, ordinary practice can use the device voice; Hands-free needs a connection.
- Romaji hides pitch accent; the app relies on the learner copying the audio.
- No automated UI tests; CI runs the fast check and the unit tests.
