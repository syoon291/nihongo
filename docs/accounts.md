---
owns:
  - account.js
  - account-view.js
  - account-config.js
  - tests/account.test.mjs
status: current
---

# Accounts

Nihongo Ears can keep each person's progress in their own account on the owner's backend (Supabase, Tokyo; the private repo `syoon291/backend` holds the schema `nihongo`, its access rules and the privacy note), the same project genki and tane use. The phone keeps its own copy in `localStorage` and works with no signal; the account is a second copy, merged record by record, so another phone or a computer picks up where the learner left off.

## Turned on by config

`account-config.js` holds the project address and its **publishable** key, both public by design: the key can do nothing without a signed-in person, and the database shows each person only their own rows. With both empty, the Account panel does not appear and no account call runs.

`scripts/set-account.mjs <url> <publishable key>` (or `off`) writes both and keeps the Content Security Policy's `connect-src` in `index.html` in step. `scripts/check.mjs` (rules in `scripts/account-rules.mjs`) fails if only one is set, if the address is not a `*.supabase.co` project, if the key is anything but a publishable key (the service key never enters this public repo), if `connect-src` does not match the config exactly, if any module but `account-config.js` names a Supabase address, if any module but `account.js` calls the backend (`/auth/v1/`, `/rest/v1/`), or if any module but `account-view.js` imports the config.

## Signing in

Invite only, no passwords. The Account panel on the Settings screen (below Settings & backup; opened from the header button) is closed unless there is something to do or read (an error, a status message, a sign-in in progress, a signed-in account that is not the linked one) and stays as the person left it when the view redraws. Open, it shows the privacy note and asks for the email the owner invited, with a box to tick that the note was read. **Email me a code** asks the sign-in service for a code with `create_user: false`, so it never makes an account; an email that was not invited gets "That email has not been invited". The learner types the 6-digit code (`one-time-code` autofill works on iPhone).

The code is the main way in because a link in an email opens Safari, which has its own storage, not the home-screen app's. The email's link still works in a browser: it lands with the tokens in the URL hash, which `app.js` takes out of the address bar before anything else runs, and opens Settings, where the result shows; `acceptSignInLink` asks "Sign in to Nihongo Ears as <email>?" before using them, because anyone invited could send a link that signs in to their own account.

The session (`{ accessToken, refreshToken, expiresAt, user: { id, email } }`) lives under its own `localStorage` key, `nihongo.account`, never in the progress object, so a backup never carries it. Tokens only go into request headers. The access token is refreshed a minute before it expires and once more on a 401; a refresh the service refuses (400/401/403) forgets the session.

## What becomes rows

`account.js` (pure, fetch passed in, tested in `tests/account.test.mjs` against a mocked backend) turns progress into one row of `nihongo.records` per record:

| Store | Key | Edited time |
|-------|-----|-------------|
| `cards` | card id (`{ reps, best, ease, interval, due, lapses, learnedAt, at }`) | `card.at` |
| `catches` | catch id | `catch.at` |
| `tests` | test id (`{ id, version, day, at, earComfort, goalNote, level, scores, answers }`) | `test.at` |
| `used` | `entry.key` | `entry.at` |
| `activity` | `<device id>/<day>` | `day.at` |
| `settings` | `settings` | `settingsAt` (new per day, direction, speed; never the voice or the practice anchor, which are per device; see the settings allowlist in `account.js`) |

Every record carries `at`, the device time in ms of its last change; progress from before accounts has none and counts as the oldest edit, except that a card from before accounts keeps its copy when it holds more reviewing (reps plus lapses) than the other one, and then takes a time just after it. A use logged before accounts gets a `key` on load, built from the entry (`l-<day>-<id>-<index>`), so a reload or a second import gives the same key; `load` writes it back once. A delete (a caught word and its card) is kept in `deleted` and travels as a tombstone row.

Activity is counted **per device**: the device id lives under `nihongo.device` (never in a backup), each device writes only its own `activity` rows, and other devices' counts come down into `others`. The streak, the week row and "new today" add them up, so studying on two phones the same day adds up instead of overwriting.

## Sync

`cloudSync` pulls every row (`Accept-Profile: nihongo`, 1000 a page), merges record by record with the device's rows (the newer edit wins; an exact tie is broken the same way on every device, more reviewing and then the larger JSON, so two devices never trade copies; a tombstone beats an older record and loses to a newer one) and uploads only the rows that differ from what was pulled, 500 a call, through `nihongo.push`, which writes a row only when its edited time is at least as new as the stored one. Rows the app does not understand (malformed, a newer app's store, a day that is not `YYYY-MM-DD`, a key such as `__proto__`) are never applied and never uploaded over. An edit time more than a year ahead is pulled back to a year from now. A sync never deletes a server row.

`account-view.js` then applies the result with `applyRows` to the progress **as it is now**, not the copy the sync started from, so anything learned or reviewed while the sync ran is newer, wins, and goes up next time.

- **Linking**: a device is linked to the account its progress was synced with (`owner`). The first sync asks before sending this phone's progress up; right after signing in it runs at once.
- **Another account on the same phone**: a linked device never syncs into another account. Signed in as someone else, the panel offers **Erase this phone's progress…**, after which that account's progress comes down.
- **Automatic syncs**: on open and on coming back to the app, at most every 15 minutes, and on leaving the app (`visibilitychange` to hidden) when something changed since the last sync (`dirty`, set on every save). Quiet: a failure is kept and shown in the panel ("Account · sync failed"); the next good sync clears it. **Sync now** runs one by hand.
- A sync redraws only Today and Settings (`redrawHome`); on any other screen it only updates the header, so a running review or practice is never cut into. A redraw keeps typed text, ticked boxes and focus in the panel. A failed sync also puts a dot on the header's Settings button (`accountProblem()`).

## Erase, delete, export, sign out

- **Sign out** first sends the latest progress up (on a linked device), tells the sign-in service (best effort), forgets the session, then offers to erase this phone's progress, saying whether the account has everything.
- **Delete my account…** confirms, calls the backend's `delete_my_account()` (public schema), which removes the person and every row they own in every app, then offers to erase this phone. The device stays linked to the deleted account's id, so kept progress can never sync to whoever signs in next.
- **Reset progress** (Settings) clears progress on this phone but keeps the notebook; when linked it says the account keeps its copy and it comes back on the next sync.
- **Export** is the existing Export backup.

## Not collected

Only the email address and the learner's own progress. No analytics, trackers or error reporting; the page loads no third-party code, and the CSP lets it call only its own origin and the configured project.

[Back to Architecture](architecture.md)
