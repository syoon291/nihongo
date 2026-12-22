# Nihongo Ears

A personal Japanese **speaking and listening** trainer: romaji only, audio first, built for a phone. It lives at https://syoon291.github.io/nihongo/ ("Add to Home Screen" installs it; it works offline after the first visit).

## What it does

- One tap starts a short daily session: a few due reviews and new phrases, heard and said out loud, scheduled with spaced repetition.
- Keep a forgiving streak (one phrase keeps the day, one rest day a week is free) and see "You can ..." milestones as each batch becomes solid.
- Get one real-life mission a day: a phrase to use on a person, logged in a tap. Catch words you hear in the wild to review later.
- Practise a restaurant exchange one line at a time, rehearse quick replies at the counter, or reach for a fallback phrase when you get stuck.
- Check your level and practise with lessons, shadowing, listening quizzes and recall without answer choices.
- Keep progress on your device first, with export and import for backup. An optional, invite-only account (email-code sign-in) syncs it across your devices; the voice setting stays per device.

## Surfaces and stack

- **Web app (PWA)**: plain HTML, CSS and JavaScript, recorded phrases with the browser's Japanese voice as a fallback, `localStorage` for progress, a service worker for offline use. No build step. The optional account syncs progress through the owner's Supabase project. Hosted on GitHub Pages; node unit tests in `tests/` run in CI.

## Next

- [Architecture](docs/architecture.md): how it is built, and the index of every doc
- [Local development](docs/local-dev.md): running and checking it locally
- [Accounts](docs/accounts.md): sign-in and progress sync
- [Deployment](docs/deployment.md): how a change reaches the live site and installed apps
