---
owns:
  - scripts/**
  - .claude/test-manifest.json
status: current
---

# Local Development

## Prerequisites

- Any static file server. The manifest's dev server uses Python 3's built-in one.
- Node 20 or newer, only for the fast check and the unit tests.
- A browser with a Japanese speech voice for fallback audio (desktop Safari and Chrome have one; on iPhone install one under Settings → Accessibility → Spoken Content → Voices).

Nothing to install: no packages, no build, no env files.

## Setup

Clone and serve the repo root. Opening `index.html` straight from disk does not work, because the app fetches `content.json` and module scripts need an http origin.

## Environment Variables

None.

## Running

Start the static server from `.claude/test-manifest.json` (`devServer`) and open its base URL. Progress you make is saved in that browser for that origin, so a different port starts with empty progress; use Export / Import in Settings to carry it over.

Open `/#practice` and follow both links. Check that a missed turn can be retried and that a Listening room round resumes after reload. Use synthetic notes and keep the report outside the checkout. Use loopback or HTTPS for the listening pack digest (`crypto.subtle`). On a phone use HTTPS for this check, since an ordinary HTTP LAN address may lack that API.

Open `/#wall`, deselect an exchange and preview **Print / PDF**. Check the selected pairs fit portrait A4 and Letter, then open a ready-made sheet to check the full set.

## Testing

The fast check (`stacks` in `.claude/test-manifest.json`) confirms that the app's modules (including `notebook.js` and `walk.js`) and `sw.js` parse, that `content.json` is well formed (every batch has `id`, `title`, `can` and `icon`; every item has `id`, `romaji`, `english`, `ja`; ids unique; `list` is `speak` or `listen`), that every file the service worker precaches exists, that every module the app imports is precached, that the Pages workflow's site copy step includes each of them, and the account rules ([accounts.md](accounts.md#turned-on-by-config)). The `unit` stack runs `tests/` with Node's built-in test runner, no packages: the sync against a mocked backend, lesson lookups and tutor reply matching (`tests/notebook.test.mjs`), the daily session rules and the content rules (kana-only `ja`, `words` notes as word = meaning), backup validation, the service worker and the colour contrast. Run both after any change; CI (`.github/workflows/pages.yml`, Node 20, which has no `navigator` global: a test that needs one stubs it) runs them on every pull request, so the manifest marks both stacks `"ci": "pr"`.

The optional [voice exporter tests](voice-trial.md) run separately from the Node stacks. There are no UI tests in CI. For local browser verification across `320×568` and `390×844` (light/dark), `scripts/mobile-regression.mjs` runs headless Chromium checks covering notebook create/edit/reload persistence, `localStorage` quota failure and recovery, network-isolated offline reload via `sw.js`, and synthetic account switching with a mocked Supabase origin (`PLAYWRIGHT_MODULE` and optional `PHONE_QA_MODULE` env vars; any screenshots/reports write only to an OS temp directory). A change to what a section shows still benefits from a quick look on a real phone, especially for iPhone Safari and audio playback.

Use an installed Playwright package or pass its absolute path. The optional
`PHONE_QA_MODULE` points to the local phone QA runner for the viewport matrix.
The account checks use disposable profiles. Switching accounts preserves
the browser's notebook and a second profile receives no notebook entries.

```sh
PLAYWRIGHT_MODULE=/path/to/node_modules/playwright node scripts/mobile-regression.mjs
```

## Gotchas

- **The app registers its service worker only over HTTPS.** The default HTTP dev server skips registration. `tests/service-worker.test.mjs` runs the worker with synthetic caches on one shared origin to check cleanup, request scope, network writes and offline fallback. Use HTTPS to verify registration and offline reloads in a browser.
- **Never rename or reuse an item id in `content.json`.** Progress is keyed by id; a renamed id orphans every learner's history for that card.
- **New files the app needs offline go in the `SHELL` list in `sw.js`** and the site copy step in the Pages workflow. The fast check flags entries that point at missing files and modules imported but not precached; other files left out (an image, say) are not caught.
- **Never sign in to the real backend from a test.** A browser check of the Account panel mocks the project's origin (the manifest's `notes` list the calls). The panel is on the Settings screen (header button).
- **Content licence.** The common-word batches were chosen with NINJAL's CEJC frequency list (CC BY-NC-ND). Never add its ranks, counts or a copy to this public repo; see [frontend.md](frontend.md#content).
- A headless browser usually has no Japanese voice: Settings shows the install hint, but recordings still play. [Hands-free](frontend.md#notebook-and-hands-free) uses recordings only; check playback and the repeat pause in a browser. That is expected, not a bug.

[Back to Architecture](architecture.md)
