---
owns:
  - app.js
  - daily.js
  - backup.js
  - placement.js
  - reflex.js
  - notebook.js
  - walk.js
  - wall.js
  - practice/**
  - print/**
  - audio/**
  - tests/practice*.test.mjs
  - tests/voice*.test.mjs
  - tests/wall.test.mjs
  - tests/notebook.test.mjs
  - tests/reflex.test.mjs
  - content.json
  - tests/daily.test.mjs
  - tests/app.test.mjs
  - tests/placement.test.mjs
status: current
---

# Frontend

The app is `app.js` (state, audio, views, events), rendered into the one `<main id="view">` element of `index.html`, with the daily-session rules in the pure module `daily.js` and the state defaults and backup validation in `backup.js` (both unit-tested). The bottom bar switches between three tabs, and each re-renders the view from current state. Screens opened from a tab (the daily session, Review, Shadowing, listening practice, the word list) keep that tab lit. Settings is its own screen, opened from the header button.

A running session is full-screen: `go()`/`render()` set `body.immersive` (header and tabs hidden) for the daily session and for a batch lesson, Shadowing or listening practice once its queue is running. Only screens with their own exit are immersive, so full Review keeps its tabs. After every `go()` except the first load, focus moves to `main`. A redraw of the same screen (a sync landing, a logged use) keeps open panels, typed text, checkbox state and focus in the Account panel and the word search.

## Sections

| Tab | What it does |
|-----|--------------|
| Today (`home`) | An illustrated hero (inline SVG scene, morning, day or night by the hour via `dayPart`) with the greeting and one line of encouragement, a progress ring toward the 8-card full day, one **Start** button that becomes Keep going / One more round, and the chosen anchor under it. Below: the real-life mission, a "This week" row of seven day dots (full day, practised, rest day, none), and the next "You can ..." milestone with a progress bar and a collapsed list of those already reached. No due count or backlog number is shown anywhere on this tab or the tab bar, on purpose |
| Practice (`learn`) | Extra practice, never required. A hub of mode tiles ([Notebook and Hands-free](#notebook-and-hands-free), Blind Ear, Konbini Reflex, Level test, Review for everything due, Shadowing, Listening practice on up to 15 learned listen words and needing at least 2, and Word list), then the lesson rows: one per batch with its `icon` tile, a speak/listen label, a progress bar and Start / Go on / done (listen batches also have a Quiz button). Inside a batch: each new card plays its audio, the learner says it twice, then adds it to review or skips. A finished batch can be browsed again without adding cards |
| Real life (`life`) | [Phrase wall](#phrase-wall), bailout lines, the [restaurant exchange](#restaurant-practice), Word catcher (romaji guess, optional meaning and note; can be added to review), "Used it today" list of learned speak phrases with an optional note, and a recent-use log |

Screens reached from the tabs:

| Screen | What it does |
|--------|--------------|
| Settings (`settings`, header button) | The Settings & backup panel and the Account panel ([accounts.md](accounts.md)), with a back button to Today. The header button shows a dot, and its label becomes "Settings: the last sync failed", when `accountProblem()` (`account-view.js`) is true. An email sign-in link lands here |
| Word list (`words`, from Practice) | Every phrase in the app grouped by batch, searchable across romaji, English and the words note. All space-separated terms must occur somewhere in the same item, in any order, ignoring case and accents. When nothing matches, Clear search restores the list and focuses the input. Each phrase has a play button; phrases in review have a "learned" tag. A separate link opens the full 1,000-word list on claude.ai with the owner's sign-in |
| Daily session (`daily`, from Today) | The mixed session described below |
| Review (`review`, from Practice) | Due cards in random order. Direction is a setting: *Hear → meaning* (audio first), *Meaning → say it* (English first, audio after reveal), or *Mix*. Grades Again / Hard / Good / Easy, each showing its next interval. Again puts the card back at the end of the session |
| Shadowing (`speak`, from Practice) | Pick "my learned phrases" (up to 15, shuffled) or any speak batch. Each phrase plays, then a "your turn" bar runs for about 1.6x the phrase's spoken length, then the learner rates it Again / Close / Nailed it |
| Listening practice (`practice`, from Practice) | The word plays, the learner picks its meaning from four choices (distractors from the same batch first, then any listen word). Right turns green, a wrong pick red, the romaji appears, and a wrong pick replays the word; a missed word comes back once at the end. Never touches review cards; each pick counts as activity (`practiced`). Without a Japanese voice the romaji shows up front instead |
| Level test (`test`, from Today or Practice) | 23-item diagnostic check across all 5 curriculum tiers (`b1`–`b23`) plus 2 real-conversation stretch prompts (15 ear checks with optional romaji hint/skip, 6 active speaking checks, 1 fast-speech listening stretch, 1 casual sentence builder, and a normal-speed ear check-in). Saves results to `state.tests` (synced to the account and included in backups) with a tier breakdown and one-tap Copy Results button without modifying review cards |

The header's streak pill updates on every render.

### Notebook and Hands-free

Open Notebook from Today or Practice, or use **Ask / note** on a phrase to attach its romaji and English. Tap a word to ask its meaning, or to insert it into a draft. `notebook.js` looks up answers offline: the current phrase’s `words` definitions take priority, followed by phrase matches in romaji or English. Definitions from other lessons are labeled separately. Saved entries can be edited in place (`Edit` → `Save changes`, backed by `updateEntry`) or deleted; if `localStorage` rejects a write (such as `QuotaExceededError`), the sheet shows an error in its status line without clearing the in-memory draft so the learner can copy or retry once space is available.

Unmatched questions stay open. Use **Open only** to find them without scrolling through notes and answered lookups. Answer one by hand, or copy only the questions displayed in the notebook that are still open (IDs, text and phrase context, not notes) to a tutor and paste back a JSON object mapping IDs to answers. Only matching open questions receive answers. The app makes no tutor request.

Everyone using this site in the same browser profile shares one notebook, stored under `nihongo.notebook.v1`, outside account sync and progress backups. Resetting progress leaves them in place. Delete individual entries in Notebook; clearing site data loses the notebook.

Practice → Hands-free (`walk.js`) plays a lesson’s recordings in order with a pause to repeat each line. Keep the screen open and choose headphones or glasses through the phone’s audio output. Ask / note pauses playback. Unavailable recordings pause the lesson for retry rather than switching to speech synthesis. Listening here does not grade cards or change progress.

### Conversation and listening

Open `#practice` for two standalone pages. Both return to Practice and work without an account. Their localStorage records stay out of daily grades, progress backups and account sync.

- **One more turn** (`practice/speak.html`). Listen to a conversation, change one detail and say a reply before revealing an example. Mark whether you met the goal and retry missed turns. The browser keeps the session under `nihongo.conversations.v1`.
- **Listening room** (`practice/listen.html`). Compare two takes blind using the bundled `practice/recordings.json` or [a local pack](voice-trial.md). Pick a take, mark a tie or flag a prompt for review. Choices and notes stay in this browser under a pack-specific `nihongo.listening.v1.` key. The downloaded `listening-report.json` includes notes. Keep it private.

Before saving, `practice/storage.js` checks the stored value against the last one this tab read or wrote. If another tab changes a round, copy any unsaved notes and reload. Clearing practice data dismisses open rounds, including when returning with Back. People sharing a browser profile can see its saved notes. Course reset leaves these records in place. **Settings → Clear scene marks and listening data** asks for confirmation before deleting scene marks, scene settings and all packs’ choices and notes in this browser. The course, notebook and downloaded reports remain.

### Phrase wall

Open `#wall` or bookmark a specific situation, such as `#wall/asking-for-help`. Selecting a situation updates the address without adding history for each tap. A bookmark starts with all available exchanges selected. Replay position and answers stay out of the address. Leaving the wall clears the fragment.

Real life → **Phrase wall** opens four situations. Pick a situation and check the exchanges you want to take with you. Each pair keeps a line you might hear with one possible reply. Play either side on the sheet, or use **Try by ear** to hear only the prompt and try answering from the English cue. **Show what they said** gives just the prompt. **Hear a reply** plays and reveals an example answer. Finish or exit to return to your selections.

**Ready-made PDFs** links to full Study and Recall sheets in A4 and Letter under `print/`. For just the checked exchanges, **Print / PDF** opens the browser print dialog. Choose portrait A4 or US Letter. The printed page keeps the two speakers in separate columns so you can cover the replies. **Leave replies blank on paper** replaces the reply romaji with a writing line and keeps the English cue. The page includes space to add a follow-up by hand.

`wall.js` resolves fixed IDs against lesson items and counter drills, skipping incomplete pairs from older caches. It never reads the learner’s catches or notebook. Selection lives in the current screen session, and listening uses the [usual recordings and voice fallback](#audio). If both playback methods fail, the message appears beside the affected control and is announced to screen readers. Play again to retry. Nothing is graded, saved or synced.

### Restaurant practice

Real life → At a restaurant reuses four phrase IDs across batches 25 and 29. Each step plays the existing audio; no new review state is created. Older cached content missing one of the four IDs omits the sequence until refreshed.

The order comes from the restaurant sequence in `reflex.js`: ask for a recommendation, check ingredients, optionally request an omission, then ask how to eat the dish. In contrast, Konbini Reflex plays a clerk's line and gives the learner a timed turn to respond.

## Daily session

One **Start** on Today builds the whole day's practice (`startDaily` in `app.js`, `buildSession` in `daily.js`) as a queue of steps, each a `new`, `hear` or `say` card:

- **Reviews**: at most 10 due cards, oldest due first, shuffled. A card with audio that has not passed yet (or any `listen` word) is asked by ear with four meanings to pick from (`choicesFor`: same batch first, then same list); a passed phrase is said out loud from its English, revealed with Check, then marked Got it / Missed it. A caught word has no audio, so it is always the say kind.
- **New cards**: up to 4 (`newAllowance`), capped by what is left of Settings' new-per-day, 2 when more than 10 are due and 0 when more than 20. Never from caught words. Each shows its audio and romaji and is added to review on "I said it" (or as already known with "I already know this one", which grades it Easy and drops its later recall). A new card is placed every third step starting at the third and asked again by ear four steps after it.
- **Extras**: if the queue is under the goal of `GOAL` (8), it is filled with cards that are not due (`extra`). They count as `practiced` activity and never touch the review schedule.
- **Misses** go back once at the end of the session. Reviews and new cards write the card with `schedule()` and count `reviews` / `learned`.

A right ear answer moves on by itself after 1.6 s; a wrong one replays the word and waits for Next. The finish screen shows the right-first-time count, the streak, any milestones newly reached, the mission, and (until one is chosen) the anchor question.

### Streak

`streakInfo` in `daily.js`, computed from activity alone (this device's plus `others`, via `activeOn`), so every device agrees and nothing extra is synced. Any one card or logged use keeps the day. One missed day in each run of 7 days is a free rest day: it neither adds to the streak nor ends it; two misses in a row, or a second within the week, end it. Today still pending does not break the streak. A day with at least `GOAL` cards (reviews, learned, spoken, practiced) is a full day.

### Milestones and mission

- Each batch has a `can` line ("Keep a conversation going when you get lost"). A batch is reached (`milestones`) once every item's `best` is at least 2, so a later miss never takes it away. Today shows the next one with progress, and the finish screen announces new ones.
- The mission (`missionFor`) is one learned speak phrase to use on a person today: the one used least before today, from cards learned before today when any exist, the same all day. "I used it" appends to the existing `used` log and counts `used` activity.
- The anchor (`settings.anchor`: After my morning coffee, On the train, At lunch, Before bed) is chosen in Settings or after the first session and shown under Start. It is a device setting only and does not sync ([accounts.md](accounts.md)).

XP, badges and leaderboards are left out on purpose.

## State

The browser stores one JSON object under `nihongo.v1`. Before writing or clearing it, the app compares the stored string with the last version this tab read or wrote. A change in a second tab requires a reload. A failed save leaves the in-memory progress available and shows a warning instead of a success message.

| Field | Shape | Meaning |
|-------|-------|---------|
| `cards` | id → `{ reps, best, ease, interval, due, lapses, learnedAt, at }` | One entry per card in review. Ids are content item ids, or `c-<id>` for a caught word. `best` is the longest run of passes (a miss resets `reps`, never `best`); cards saved before it count `reps` as `best` |
| `activity` | day → `{ reviews, learned, spoken, used, practiced, at }` | This device's daily counters; with `others`, drive the streak, the week row and "new today" |
| `others` | device → day → counters | Other devices' daily counters, from the account ([accounts.md](accounts.md)) |
| `used` | `[{ id, day, note, key, at }]` | Real-life use log |
| `catches` | `[{ id, romaji, english, note, day, inReview, at }]` | Caught words; `id` is a timestamp |
| `tests` | `[{ id, version, day, at, earComfort, goalNote, level, scores, answers }]` | Completed level-test results; `id` is a timestamp |
| `settings` | `{ newPerDay, direction, rate, voice, anchor? }` | Defaults: 20 per day, `listen`, rate 0.9, automatic voice, no anchor; `settingsAt` is when a synced one last changed (`voice` and `anchor` never sync) |
| `deleted` | `"<store>\0<key>"` → ms | Deletes, so they reach the account |

`at` is the time of a record's last change (ms), what the account sync compares. The sign-in lives under `nihongo.account` and the device id under `nihongo.device`, outside this object.

Loading (and importing) merges saved state over a blank one (`normalize` in `backup.js`), so new fields get defaults without a migration; a use logged before accounts gets a `key`. Dates are local-time `YYYY-MM-DD` strings (`dayKey`, `addDays`).

Transient per-tab state (the current queue, position, phase) lives in a `session` variable and is dropped on every tab switch.

## Spaced repetition

SM-2 style, in `schedule()` (`daily.js`). Grades map to 1 (again), 3 (hard), 4 (good), 5 (easy). Again resets reps and makes the card due today. A first pass sets 1 day (3 on easy); a second pass 2 / 4 / 6 days by grade; after that the interval grows by the card's ease (x1.2 on hard, ease x1.3 on easy). Ease starts at 2.5 and never drops below 1.3.

## Content

`content.json` holds `batches` (30 batches, 376 items), each `{ id, title, can, icon, list, items }`. `can` is the "You can ..." milestone line shown when the batch is solid. `icon` is the short glyph on the batch's lesson tile. `list` is `speak` (phrases to say on demand) or `listen` (words to recognize). Batches b10 to b21 teach common spoken words inside short phrases. Each item is `{ id, romaji, english, ja, words? }`:

- `romaji` and `english` are what the learner sees.
- `ja` (kana) is never displayed. It is only what the voice reads, because text-to-speech cannot pronounce romaji correctly.
- `words` (optional) is a note on the common words in the phrase, written `word = meaning`, several joined with ` · ` ("gohan = meal, rice"). It shows under the meaning, and in a listening question only after the answer; the word list always shows it.
- Ids must be unique and must never change: progress is stored by id, so renaming one silently orphans that card's history.

To add material, add items to a batch or add a new batch. The fast check (`.claude/test-manifest.json`) catches duplicate ids, a missing field (including a batch's `can` and `icon`) and a bad `list` value. `tests/daily.test.mjs` checks that `ja` is kana only (no kanji), that nothing the learner sees holds Japanese script, and that every `words` note reads as `word = meaning`.

Word choice for the common-word batches was informed by NINJAL's CEJC word-frequency list, which is licensed CC BY-NC-ND. The phrases and meanings are our own. This repo is public: never add that list's ranks, counts or any copy of it to it, in content or docs.

Romaji conventions in the content: vowels are always *a i u e o*; a doubled consonant (*chotto*, *matte*) is a short pause; a macron (*ō*, *ū*) is a long vowel.

`app.js` fetches `content.json` with `no-cache` on every start so learners get updated phrases when they open the app online. If the request fails or times out, the [service worker](deployment.md#how-updates-reach-learners) can supply the lesson data from the current Nihongo Ears cache.

## Audio

`speak()` stops the previous sound and, in automatic voice mode, tries the supplied recording or `audio/<id>.mp3` for a library item. When playback fails or a learner has selected a device voice, `speakSynth()` uses `speechSynthesis` with `lang = ja-JP`. Voice choice: the one picked in Settings, else the first Japanese voice whose name suggests quality (premium, enhanced, Kyoko, O-ren, Google), else any Japanese voice. Speed comes from Settings (slow 0.7, natural 0.9, fast 1). iOS Safari sometimes never fires the end event, so each utterance also resolves after a timeout estimated from its length. Caught words have no `ja` and therefore no audio.

On iPhone a better voice comes from Settings → Accessibility → Spoken Content → Voices → Japanese; the app's Settings panel says so when it finds no Japanese voice.

The batch generator (`scripts/generate-audio.py`) preserves existing masters for `b1-04`, `b30-02`, `rx-01` and `rx-02` even when overwriting other clips.

## Backup

Export downloads `nihongo-backup-<date>.json` as `{ app, exported, state }`. Import checks the app, stores and individual records before asking to replace local progress. If the saved progress changed while the file was opening, reload and check it first. The app saves the replacement before displaying or syncing it. A failed restore leaves existing progress intact. Reset erases progress on this device after confirmation. Only successfully synced progress can return from the account.

## API integration

Besides `content.json` and the app files, only the account sync talks to a server: the owner's Supabase project, from `account.js` only. See [accounts.md](accounts.md).

[Back to Architecture](architecture.md)
