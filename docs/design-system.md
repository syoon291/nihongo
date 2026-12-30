---
owns:
  - styles.css
  - icons/**
status: current
---

# Design System

Warm paper and ink with a single red accent, built for one-handed use on a phone. All values are CSS custom properties on `:root` in `styles.css`; components use the tokens, never raw colors.

## Color tokens

| Token | Role |
|-------|------|
| `--bg` | Page background (warm off-white; near-black brown in dark mode) |
| `--surface`, `--surface-2` | Cards; secondary fills (segmented controls, progress tracks, empty week dots) |
| `--ink`, `--muted` | Primary text; secondary text and hints |
| `--line` | Borders and dividers |
| `--accent`, `--accent-ink`, `--accent-soft` | Primary buttons, the streak pill, the "Again" grade, destructive actions, full-day dots; text on accent; soft accent fills (practised-day dots, a pressed toggle) |
| `--good` | Success: "in review" / "used" tags, the "your turn" state in shadowing, a milestone just reached (`.won`) |
| `--warn` | Reserved for warnings; defined in both schemes but not used by any component yet |

On screen, dark mode follows the system (`prefers-color-scheme: dark`), redefining the same tokens. `index.html` sets a matching `theme-color` for each scheme, and `manifest.webmanifest` uses the light background.

Shape and depth: `--radius` for cards and buttons, `--shadow` for raised surfaces, `--tabs-h` for the bottom bar height (safe-area insets are added on top).

## Components

- **Card** (`.card`), with `.flash` for the big study card (romaji large, English under it, a hint line) and `.empty` for end-of-session and empty states.
- **Buttons** (`.btn`): `.primary`, `.ghost`, `.sm` (44px minimum height), `.block` (full width), `.big` (58px: Start, Next); `aria-pressed=true` gives any button the pressed look (the anchor picker). Grade rows (`.grades`) are an equal-width grid; `.grades.two` is the Missed it / Got it pair.
- **Play button** (`.play`): the round audio control on study cards. Real life uses the small variant for each restaurant line, with the spoken phrase in its accessible name.
- **Study sheet** (`dialog.study-sheet`): Notebook and Hands-free open from the bottom on phones and centre from 600px up. The sticky heading keeps Close in reach while the sheet scrolls. Notebook marks the source phrase with an accent rule (`.phrase-ref`), wraps word buttons onto new lines (`.word-picks`), shows **Open only** as a pressed filter, and styles storage/validation errors on `[role=status].bad` with `--accent`.
- **Phrase wall** (`.wall`) pairs an accent prompt label with a green (`--good`) reply label. Print shows only `.wall-paper` in the light palette, with two portrait columns and dashed lines for blank replies.
- **Restaurant exchange** (`details.card.restaurant`): a summary at least 44px tall opens an ordered list. Each row pairs a muted, numbered cue with the romaji and English, so the learner can choose a response without starting a timed exercise.
- **Answer choices** (`.choices`): a stacked grid of `.btn`s for listening practice; after a pick they are disabled, the right one marked `.right` (`--good`), a wrong pick `.wrong` (`--accent`), the rest dimmed.
- **Lists** (`.list`, `.batch-btn`) with a trailing `.tag` (`.good` variant).
- **Segmented control** (`.seg`) for review direction; `aria-pressed` marks the choice.
- **Progress** (`.progress`), the shadowing turn bar (`.turn`, animated over `--dur`).
- **Today hero** (`.hero` with `.morning`, `.day` or `.night`, chosen by the hour; `.scene` the inline SVG view with `.orb`; `.hero-text`, `.hero-body` and the progress `.ring`): the Start area. Below it **Today** (`.mission`, `.week`, `.cans`): the mission row (phrase left, button right), the seven-day row of round dots (`.full` accent, `.some` soft accent, `.rest` dashed outline, empty grey; today's letter bold) and the `.plain` collapsible list of milestones reached. There is no stats grid, bar chart or due badge: Today shows no backlog number on purpose.
- **Practice hub** (`.modes` with `.mode` tiles, each `m-<kind>`; `.lessons` rows of `.lesson` with a `.tile` colour `c0`..`c5`, `.progress` and a `.get` label; `.quiz` for a listen batch's Quiz button, wrapping cleanly under the lesson text at `<= 375px` so narrow 320px phones never clip titles) and the word list (`.list` rows with `.words` notes).
- **Header** (`.icon-btn` Settings button, its `i` the problem dot) and **immersive** mode (`body.immersive` hides `.top` and `.tabs` and gives the session the screen).
- **Daily session** (`.session-top` with the close button and progress bar, `.say-front` the English prompt, `.new-tag`, `.actions`) and its finish screen (`.finish` with the rising `.sun` and `.streak-line`; the sunrise animation is the only celebration, no confetti or points).
- **Account panel** (a `details.card` on Settings, closed unless there is something to do or read; the card summary marker rules use `details.card > summary` so nested summaries are unaffected): `.facts` (label left, value right), `.privacy` (the collapsible privacy note), `label.check` (a checkbox row), `.msg` status lines (`.good` / `.bad`, hidden when empty), and `.btn.danger` for Delete my account (accent text).
- **Toast** (`.toast`): short status messages, gone after about two seconds.
- **Bottom tabs** (`.tabs`): three equal columns (Today, Practice, Real life), icon + label, `aria-current="page"` on the active one, no badge.

## Focus

Ready-made PDF links use a solid accent outline. Standard controls use a 3px outline in `--accent` at 55%, offset 2px, on `:focus-visible` only, so a mouse or touch never draws it. Never remove an outline without a `:focus-visible` style in its place. The view (`main`, `tabindex="-1"`) takes focus when clicked: `main:focus:not(:focus-visible)` keeps that ring hidden for the mouse, and `main:focus-visible` gets the same ring.

## Icons

`icons/icon.svg` is the source; the PNGs (180 for the iOS home screen, 192 and 512 for the manifest, 512 also as maskable) are exports of it.

## Voice of the copy

Short, encouraging, second person ("A few minutes now keeps them sticky", "Nice work using it for real"). Japanese appears in romaji only, including greetings (Ohayō, Konnichiwa, Konbanwa). No kana or kanji anywhere in the interface.

[Back to Architecture](architecture.md)
