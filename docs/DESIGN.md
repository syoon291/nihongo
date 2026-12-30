---
owns:
  - styles.css
  - index.html
status: current
---

# Nihongo Ears — Design System (`DESIGN.md`)

Apple-native, audio-first, zero-dependency phone PWA design contract (`390×844` primary, `320×568` floor). Preserves Nihongo Ears' warm washi-paper and vermilion-torii palette, SF Pro Rounded friendliness, time-of-day Mt. Fuji hero, and distraction-free full-screen study sessions.

## 1. Palette & Materials

| Token | Light | Dark | Role |
|---|---|---|---|
| `--bg` | `#f7f3ec` | `#16130f` | Warm washi canvas / deep charcoal night canvas |
| `--surface` | `#fffdf9` | `#211d18` | Elevated card & grouped list surface |
| `--surface-2` | `#efe8dc` | `#2b2620` | Segmented tracks, progress wells, secondary pills |
| `--ink` | `#1f1a14` | `#f3ece1` | Primary text |
| `--muted` | `#6d6254` | `#a99d8c` | Secondary labels & English glosses |
| `--accent` | `#b52d22` | `#ef6a5b` | Vermilion primary CTA, active tab, audio play orb |
| `--accent-soft` | `#f9e4df` | `#3d2420` | Active tab capsule pill, active streak pill |
| `--good` | `#266e43` | `#6cc492` | Mastery, milestones, shadowing turn indicator |

### Liquid Glass Chrome
- **Floating 3-Tab Capsule & Sticky Header:** `backdrop-filter: saturate(180%) blur(24px)` over `color-mix(in srgb, var(--surface) 78%, transparent)` with `1px` specular top inner highlight (`--glass-highlight`) and floating ambient shadow.
- **Immersive Study Mode (`.immersive`):** Hides top bar and floating tab capsule cleanly during active daily/drill/test sessions so 100% of attention stays on listening and speaking.

## 2. Typography & Numerals

- **Font stack:** `ui-rounded, "SF Pro Rounded", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif` with `-webkit-font-smoothing: antialiased`.
- **Optical tracking:** `-0.025em` on headings (`h2` 32px extrabold, flashcard romaji 38px), clean untracked labels.
- **Tabular numerals:** `font-variant-numeric: tabular-nums` on streaks, ring counters, session counters, level-test KPIs, and lesson progress.
- **Input floor:** `>= 16px` on all inputs/selects/textareas to prevent iOS Safari focus zoom; compact `<= 375px` lesson rows wrap secondary `.quiz` pills cleanly so `320×568` stays unclipped.

- **Practice tiles:** Keep both columns shrinkable and allow link text to wrap inside each tile at the 320px phone floor.

## 3. Motion & Tactile Feedback

- **Status messages** use the available width with a 16px gutter on each side, wrap at the card radius and stay for 5.2 seconds when longer than 50 characters. Short notices stay for 2.2 seconds.

- **CSS `linear()` springs:** `--spring-snappy` for button/tile/lesson/play-orb press rebound (`:active { transform: scale(0.96) }`) and toast entry; `--spring-card` for flashcard `.enter` glide.
- **GPU-only animation:** Shadowing turn timer animates `transform: scaleX()` (never layout-thrashing `width`).
- **View Transitions:** `document.startViewTransition()` on screen navigation with pinned `top-bar` and `tab-bar`, gated on `prefers-reduced-motion: reduce`.

## 4. Anti-Slop & Integrity Guardrails

- Zero third-party scripts/fonts/CDNs; strict CSP (`script-src 'self'`).
- Never rename content item IDs in `content.json`; keep `ja` in kana (audio-only) and visible Japanese in romaji.
