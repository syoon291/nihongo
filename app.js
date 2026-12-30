// Nihongo Ears: a personal Japanese speaking & listening trainer.
// Progress lives in this browser (localStorage). Signing in to an account
// (account-view.js) also keeps a copy there, synced record by record.
import { setAccountHooks, accountsOn, accountProblem, accountStale, resetLocalProgress, accountHTML, handleAccountAct, handleAccountSubmit, markDirty, resetNote, accountAutoSync, isSignInHash, acceptSignInLink } from "./account-view.js";
import { clearPractice } from "./practice/storage.js";
import { openWalk } from "./walk.js";
import { createWall, wallStep, wallHTML, isWallLink, wallLink } from "./wall.js";
import { openNotebook } from "./notebook.js";
import { blank, normalize, validateBackup } from "./backup.js";
import { dayKey, addDays, shuffle, schedule as scheduleOn, newCard as newCardOn, streakInfo, buildSession, choicesFor, milestones, missionFor, GOAL } from "./daily.js";
import { PLACEMENT_QUESTIONS, EAR_COMFORT, buildPlacementChoices, scorePlacement, formatPlacementReport } from "./placement.js";
import { RESTAURANT_STEPS, BAILOUT_PHRASES, REFLEX_SCENARIOS, REFLEX_SETS, buildReflexQueue, buildBlindQueue, wordSearchText, phraseMatcher } from "./reflex.js";

const KEY = "nihongo.v1";
const $view = document.getElementById("view");

// ------------------------------------------------------------------ dates
const today = () => dayKey();

// ------------------------------------------------------------------ state
// Every record carries `at`, the time of its last change (ms), so the account
// sync can keep the newer change. Progress from before that has none.

// This browser's id: activity is counted per device, so two phones add up.
// Its own key, so a backup never carries it to another device.
const DEVICE_KEY = "nihongo.device";
let cachedDeviceId = null;
function deviceId() {
  if (cachedDeviceId) return cachedDeviceId;
  let id = "";
  try { id = localStorage.getItem(DEVICE_KEY) || ""; } catch {}
  if (!id) { id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36); try { localStorage.setItem(DEVICE_KEY, id); } catch {} }
  cachedDeviceId = id;
  return id;
}
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

// Remember the exact progress last read or written here. A sibling tab can
// save new work without changing the signed-in account or reset marker.
let storedProgress;
function progressCurrent() {
  try { return localStorage.getItem(KEY) === storedProgress; }
  catch { return false; }
}
function storeProgress(next) {
  if (!progressCurrent()) throw new Error("Reload to see the latest progress.");
  const raw = JSON.stringify(next);
  localStorage.setItem(KEY, raw);
  storedProgress = raw;
}
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    storedProgress = raw;
    if (!raw) return blank();
    const parsed = JSON.parse(raw), s = normalize(parsed);
    // Keep the keys given to uses logged before accounts (a failed write is fine: they are the same next time).
    if (Array.isArray(parsed.used) && parsed.used.some((u) => u && !u.key)) try { storeProgress(s); } catch {}
    return s;
  } catch { return blank(); }
}
let state = load();
let catchMap = new Map(); // "c-<id>" -> item
function indexCatches() {
  catchMap = new Map();
  for (const c of state.catches) {
    const id = `c-${c.id}`;
    catchMap.set(id, { id, romaji: c.romaji, english: c.english || "(your own word)", ja: "", batch: "catch", list: "listen", note: c.note });
  }
}
indexCatches();
function save() {
  if (accountStale() || !progressCurrent()) {
    toast("Check browser storage and reload to see the latest progress before saving.");
    return false;
  }
  try { storeProgress(state); markDirty(); return true; }
  catch { toast("Couldn't save — storage may be full or blocked. Changes stay in memory until saved."); return false; }
}
function bump(field, n = 1) {
  const d = today();
  const a = (state.activity[d] ||= { reviews: 0, learned: 0, spoken: 0, used: 0, practiced: 0 });
  a[field] = (a[field] || 0) + n;
  a.at = Date.now();
}
// A day's counts on every device (this one plus the account's other devices).
const FIELDS = ["reviews", "learned", "spoken", "used", "practiced"];
function dayCounts(day) {
  const sum = Object.fromEntries(FIELDS.map((f) => [f, 0]));
  for (const a of [state.activity[day], ...Object.values(state.others).map((days) => days[day])]) if (a) for (const f of FIELDS) sum[f] += Number(a[f]) || 0;
  return sum;
}
const DELETED_SEP = "\u0000";
const tombstone = (store, key) => { state.deleted[`${store}${DELETED_SEP}${key}`] = Date.now(); };

// ------------------------------------------------------------------ content
let batches = [];
let items = new Map(); // id -> item (with batch info)

async function loadContent() {
  const res = await fetch("content.json", { cache: "no-cache" });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  batches = data.batches;
  for (const b of batches) for (const it of b.items) items.set(it.id, { ...it, batch: b.id, list: b.list });
}
function itemOf(id) {
  return items.get(id) ?? catchMap.get(id) ?? null;
}

// ------------------------------------------------------------------ audio
let jaVoice = null;
let currentAudio = null;
let playbackId = 0;
function stopAudio() {
  playbackId++;
  if (currentAudio) {
    try { currentAudio.pause(); currentAudio.currentTime = 0; } catch {}
    currentAudio = null;
  }
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}
function pickVoice() {
  const voices = speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith("ja"));
  jaVoice = voices.find((v) => v.name === state.settings.voice) || voices.find((v) => /premium|enhanced|kyoko|o-ren|google/i.test(v.name)) || voices[0] || null;
  return voices;
}
if ("speechSynthesis" in window) {
  pickVoice();
  speechSynthesis.onvoiceschanged = () => { pickVoice(); };
}
function playRecorded(src, playbackRate) {
  return new Promise((resolve) => {
    const a = new Audio(src);
    currentAudio = a;
    a.playbackRate = playbackRate;
    let settled = false;
    const done = (ok) => {
      if (!settled) {
        settled = true;
        clearTimeout(guard);
        if (currentAudio === a) currentAudio = null;
        resolve(ok);
      }
    };
    const guard = setTimeout(() => done(true), 10000);
    a.onended = () => done(true);
    a.onerror = () => done(false);
    const p = a.play();
    if (p && typeof p.catch === "function") p.catch(() => done(false));
  });
}
function speakSynth(item, playbackRate) {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window) || !item?.ja) { resolve(false); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(item.ja);
    u.lang = "ja-JP";
    if (jaVoice) u.voice = jaVoice;
    u.rate = playbackRate;
    // iOS Safari sometimes never fires onend: give up waiting after a generous estimate.
    let settled = false;
    const done = (ok) => { if (!settled) { settled = true; clearTimeout(guard); resolve(ok); } };
    const guard = setTimeout(() => done(true), 2500 + item.ja.length * 450 / u.rate);
    u.onend = () => done(true);
    u.onerror = () => done(false);
    speechSynthesis.speak(u);
  });
}
async function speak(item, { rate } = {}) {
  if (!item?.ja) return false;
  stopAudio();
  const playbackRate = rate ?? state.settings.rate;
  const useRecorded = !state.settings.voice && (item.audio || (item.id && items.has(item.id)));
  if (useRecorded) {
    const src = item.audio || `audio/${item.id}.mp3`;
    const request = playbackId;
    if (await playRecorded(src, playbackRate)) return true;
    if (request !== playbackId) return false; // An interrupted clip must not start a late fallback.
  }
  return speakSynth(item, playbackRate);
}

// ------------------------------------------------------------------ cards (the rules are in daily.js)
const schedule = (card, grade) => scheduleOn(card, grade, today());
const newCard = () => newCardOn(today());
const dueIds = () => Object.entries(state.cards).filter(([id, c]) => c.due <= today() && itemOf(id)).map(([id]) => id);
const learnedToday = () => dayCounts(today()).learned;

const cardsOn = (day) => { const a = dayCounts(day); return a.reviews + a.learned + a.spoken + a.practiced; };
const activeOn = (day) => cardsOn(day) + dayCounts(day).used > 0;
const activeDays = () => [...new Set([state.activity, ...Object.values(state.others)].flatMap((days) => Object.keys(days)))].filter(activeOn).sort();
const allItems = () => [...items.values(), ...catchMap.values()];

// ------------------------------------------------------------------ helpers
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
const PLAY = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.5-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z"/></svg>`;
const SLOW_RATE = 0.68;
const playControlsHTML = (id, { small = false } = {}) =>
  `<div class="play-row"><button class="play${small ? " sm" : ""}" data-play="${esc(id)}" aria-label="Play normal speed">${PLAY}</button><button class="btn sm slow-btn" data-play-slow="${esc(id)}" aria-label="Play slowly at 0.7x speed">0.7× Slow</button></div>`;
let announceTimer = null;
function announce(msg) {
  const el = document.getElementById("announcer");
  if (!el) return;
  clearTimeout(announceTimer);
  el.textContent = "";
  announceTimer = setTimeout(() => { el.textContent = msg; }, 100);
}
function toast(msg) {
  document.querySelector(".toast")?.remove();
  const t = Object.assign(document.createElement("div"), { className: "toast", textContent: msg });
  document.body.append(t);
  setTimeout(() => t.remove(), msg.length > 50 ? 5200 : 2200);
  announce(msg);
}
// The common words inside a phrase, under its meaning.
const askHTML = it => `<button class="btn sm ask-phrase" data-book="${esc(it.id)}" aria-label="Ask about ${esc(it.romaji)}">Ask / note</button>`;
const wordsHTML = (it) => (it.words ? `<div class="words">${esc(it.words)}</div>` : "");
function batchProgress(b) {
  const n = b.items.filter((it) => state.cards[it.id]).length;
  return { n, total: b.items.length, done: n === b.items.length };
}
const nextBatch = () => batches.find((b) => !batchProgress(b).done);

function updateChrome() {
  const s = streakInfo(activeOn, today());
  const pill = document.getElementById("streak-pill");
  pill.textContent = `🔥 ${s.days} day${s.days === 1 ? "" : "s"}`;
  pill.classList.toggle("on", s.doneToday);
  document.getElementById("settings-dot").hidden = !accountProblem();
  document.getElementById("open-settings").setAttribute("aria-label", accountProblem() ? "Settings: the last sync failed" : "Settings");
}

// ------------------------------------------------------------------ router
let tab = "home";
let session = null; // per-tab transient state
// Screens opened from another tab keep that tab lit.
const TAB_OF = { daily: "home", wall: "life", review: "learn", speak: "learn", practice: "learn", blind: "learn", reflex: "learn", words: "learn", test: "learn" };
function go(next, opts = {}) {
  stopAudio();
  clearTimeout(speakTimer);
  clearTimeout(dailyTimer);
  clearTimeout(reflexTimer);
  tab = next; session = opts.session ?? null;
  if (tab === "wall" || isWallLink(location.hash) || location.hash === "#practice") updateWallLink();
  for (const b of document.querySelectorAll(".tabs button")) b.setAttribute("aria-current", b.dataset.tab === (TAB_OF[tab] || tab) ? "page" : "false");
  const first = renderedTab === null;
  const switched = !first && renderedTab !== tab;
  const reducedMotion = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
  const finish = () => {
    render();
    window.scrollTo(0, 0);
    // The clicked button is gone: keep keyboard and screen-reader users at the new screen. Not on the first load, where it would draw the focus ring.
    if (!first) $view.focus({ preventScroll: true });
  };
  if (switched && typeof document.startViewTransition === "function" && !reducedMotion) {
    const vt = document.startViewTransition(finish);
    vt.ready.catch(() => {});
    vt.finished.catch(() => {});
  } else {
    finish();
  }
}
let renderedTab = null;
function render() {
  updateChrome();
  const views = { home: viewHome, daily: viewDaily, learn: viewLearn, review: viewReview, speak: viewSpeak, life: viewLife, wall: () => wallHTML(session, esc, PLAY), practice: viewPractice, blind: viewBlind, reflex: viewReflex, words: viewWords, test: viewTest, settings: viewSettings };
  document.body.classList.toggle("wall-open", tab === "wall");
  // A running session takes the whole screen: no header, no tabs. Only screens with their own way out.
  document.body.classList.toggle("immersive", tab === "daily" || (["learn", "speak", "practice", "blind", "reflex", "wall"].includes(tab) && !!session?.queue) || (tab === "test" && session?.stage === "run"));
  // A redraw of the same screen (a sync, a logged use) keeps the panels the person opened.
  const panel = (d) => d.id || d.className;
  const open = renderedTab === tab ? new Set([...$view.querySelectorAll("details[open]")].map(panel)) : new Set();
  // Typed text and the focus in the Account panel and the word search survive too (a sync can land half way through typing).
  const keep = "#account input[id], input[data-word-search]";
  const typed = renderedTab === tab ? [...$view.querySelectorAll(keep)].map((el) => [el.id, el.type === "checkbox" ? el.checked : el.value, el.dataset.rev]) : [];
  const f = typed.length && document.activeElement?.matches?.(keep) ? document.activeElement : null;
  const focus = f && { id: f.id, a: f.selectionStart, b: f.selectionEnd };
  $view.innerHTML = views[tab]();
  renderedTab = tab;
  for (const d of $view.querySelectorAll("details")) if (open.has(panel(d))) d.open = true;
  for (const [id, v, rev] of typed) {
    const el = document.getElementById(id);
    if (!el || el.dataset.rev !== rev) continue; // a spent code stays gone
    if (typeof v === "boolean") el.checked = v; else el.value = v;
  }
  const q = $view.querySelector("[data-word-search]");
  if (q?.value) filterWords(q.value);
  const back = focus && document.getElementById(focus.id);
  if (back && !back.disabled) { back.focus({ preventScroll: true }); try { back.setSelectionRange(focus.a, focus.b); } catch {} }
}

// ------------------------------------------------------------------ HOME
function viewHome() {
  const t = today(), st = streakInfo(activeOn, t), days = activeDays();
  const done = cardsOn(t), full = done >= GOAL;
  const last = days.filter((d) => d < t).at(-1);
  const away = !st.doneToday && last && last < addDays(t, -2);
  const sub = full ? "Today is done. Anything more is a bonus."
    : st.doneToday ? "Your streak is safe. Finish the rest when you like."
    : away ? "Welcome back. Nothing piled up: today is just a short one."
    : !last ? "Three minutes: hear a phrase, say it, use it."
    : st.rests.includes(addDays(t, -1)) ? "Yesterday was your rest day. One phrase today keeps the streak."
    : "One phrase keeps your streak. Three minutes makes the day.";
  const label = full ? "One more round" : done ? "Keep going" : "Start";
  return `
  <section class="hero ${dayPart()}" aria-label="Today">
    ${sceneSVG()}
    <div class="hero-text"><h2>${greeting()}</h2><p>${sub}</p></div>
    <div class="hero-body">
      <div class="row">${ringHTML(Math.min(1, done / GOAL), full ? "✓" : done, `${done} of ${GOAL} cards today`)}
        <div class="t"><b>${full ? "Today is done" : "Today's session"}</b><span class="muted small">${full ? `${done} cards` : `${done} of ${GOAL} cards · about 3 minutes`}</span>${state.settings.anchor ? `<span class="muted small">${esc(state.settings.anchor)}</span>` : ""}</div></div>
      <button class="btn primary block big" data-daily>${label}</button>
    </div>
  </section>
  <div class="stack">
    <button class="btn block" data-book="">Notebook · Questions &amp; notes</button>
    ${levelTestCardHTML()}
    ${missionHTML()}
    ${weekHTML(st, days)}
    ${nextMilestoneHTML()}
  </div>`;
}
function levelTestCardHTML() {
  const latest = state.tests.at(-1);
  if (!latest) {
    return `<section class="card level-card">
      <div class="row">
        <span class="t"><b>Check your level</b><span class="muted small">4-min test across all 23 lessons so we can tailor the app to you.</span></span>
        <button class="btn sm primary" data-go="test">Take test</button>
      </div>
    </section>`;
  }
  return `<section class="card level-card">
    <div class="row">
      <span class="t"><span class="muted small">Level check · ${esc(latest.day)}</span><b>${esc(latest.level?.label || "Saved")}</b><span class="muted small">${latest.scores?.overall?.pct ?? 0}% overall · ${latest.scores?.ear?.pct ?? 0}% by ear</span></span>
      <button class="btn sm" data-go="test">Results</button>
    </div>
  </section>`;
}
const dayPart = () => { const h = new Date().getHours(); return h >= 5 && h < 11 ? "morning" : h >= 11 && h < 18 ? "day" : "night"; };
// The view from the window: the sky follows the time of day.
const sceneSVG = () => `<svg class="scene" viewBox="0 0 390 210" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
  <circle class="orb" cx="328" cy="84" r="26"/>
  <path class="far" d="M0 176 C60 150 96 152 138 122 L190 74 Q201 66 212 74 L262 122 C304 152 340 150 390 172 V210 H0Z"/>
  <path class="snow" d="M171 91 L190 74 Q201 66 212 74 L231 92 L220 99 L211 91 L201 102 L191 91 L182 99Z"/>
  <path class="mid" d="M0 184 C70 156 130 190 200 178 S330 152 390 178 V210 H0Z"/>
  <path class="near" d="M0 200 C90 176 170 206 250 194 S350 182 390 194 V210 H0Z"/></svg>`;
function ringHTML(part, text, label) {
  const C = 2 * Math.PI * 26;
  return `<span class="ring" role="img" aria-label="${label}"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="26"/><circle class="on" cx="32" cy="32" r="26" style="stroke-dasharray:${(part * C).toFixed(1)} ${C.toFixed(1)};${part ? "" : "stroke:none"}"/></svg><b>${text}</b></span>`;
}
function weekHTML(st, days) {
  const week = Array.from({ length: 7 }, (_, i) => addDays(today(), i - 6));
  const kind = (d) => (cardsOn(d) >= GOAL ? "full" : activeOn(d) ? "some" : st.rests.includes(d) ? "rest" : "none");
  const words = { full: "full day", some: "practised", rest: "rest day", none: "no practice" };
  const long = (d) => new Date(`${d}T12:00:00`).toLocaleDateString("en", { weekday: "long" });
  return `<section class="card">
    <div class="row"><b>This week</b><span class="spacer"></span><span class="muted small">${days.length} day${days.length === 1 ? "" : "s"} practised in all</span></div>
    <div class="week" role="img" aria-label="${week.map((d) => `${long(d)}: ${words[kind(d)]}`).join(", ")}">
      ${week.map((d) => `<div class="${d === today() ? "now" : ""}"><i class="${kind(d)}">${{ full: "✓", some: "•", rest: "–", none: "" }[kind(d)]}</i><small>${long(d)[0]}</small></div>`).join("")}
    </div>
    <p class="small muted" style="margin:10px 0 0">Miss a day? One rest day a week is free.</p>
  </section>`;
}
function nextMilestoneHTML() {
  const all = milestones(batches, state.cards), done = all.filter((m) => m.done), next = all.find((m) => !m.done);
  return `<section class="card stack">
    ${next ? `<div><div class="muted small">Next: soon you can</div><b>${esc(next.can)}</b></div>
    <div class="row"><div class="progress" style="flex:1" aria-hidden="true"><i style="width:${(next.n / next.total) * 100}%"></i></div><span class="muted small">${next.n}/${next.total} solid</span></div>` : `<b>Every milestone reached.</b>`}
    ${done.length ? `<details class="plain"><summary>You can already (${done.length})</summary><ul class="cans">${done.map((m) => `<li>${esc(m.can)}</li>`).join("")}</ul></details>` : ""}
  </section>`;
}
function missionHTML() {
  const m = missionFor({ cards: state.cards, items: [...items.values()], used: state.used, today: today() });
  if (!m) return "";
  return `<section class="card mission">
    <div class="muted small">Use it on someone today</div>
    <div class="row"><button class="play sm" data-play="${m.item.id}" aria-label="Play ${esc(m.item.romaji)}">${PLAY}</button>
      <span class="t"><b>${esc(m.item.romaji)}</b><span class="muted small">${esc(m.item.english)}</span></span>
      ${m.done ? `<span class="tag good">used ✓</span>` : `<button class="btn sm" data-mission="${m.item.id}">I used it</button>`}</div>
  </section>`;
}
function greeting() {
  const h = new Date().getHours();
  return h >= 5 && h < 11 ? "Ohayō!" : h >= 11 && h < 18 ? "Konnichiwa!" : "Konbanwa!";
}
function viewSettings() {
  return `<button class="btn sm ghost" data-go="home">← Today</button><h2>Settings</h2><div class="stack">${settingsHTML()}${accountHTML()}</div>`;
}
function settingsHTML() {
  const s = state.settings;
  const voices = "speechSynthesis" in window ? pickVoice() : [];
  return `
  <section class="card">
    <div class="stack roomy">
      <div>
        <span class="field-label">Full review direction</span>
        <div class="seg" role="group" aria-label="Review direction">
          ${[["listen", "Hear → meaning"], ["speak", "Meaning → say it"], ["mix", "Mix"]].map(([v, t]) => `<button data-set-dir="${v}" aria-pressed="${s.direction === v}">${t}</button>`).join("")}
        </div>
      </div>
      <div class="row row-end">
        <div style="flex:1"><label for="npd">New cards per day</label><input id="npd" type="number" min="1" max="100" value="${s.newPerDay}" data-set="newPerDay"></div>
        <div style="flex:1"><label for="rate">Voice speed</label>
          <select id="rate" data-set="rate">${[[0.7, "Slow"], [0.9, "Natural"], [1, "Fast"]].map(([v, t]) => `<option value="${v}" ${Number(s.rate) === v ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      </div>
      <div>
        <label for="voice">Japanese voice</label>
        <select id="voice" data-set="voice"><option value="">Automatic (Natural recorded)</option>${voices.map((v) => `<option ${v.name === s.voice ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</select>
        <button class="btn sm" style="margin-top:8px" data-test-voice>Test voice</button>
      </div>
      <div>
        <span class="field-label">When I practise</span>
        ${anchorPicker()}
        <p class="small muted" style="margin:8px 0 0">Want a nudge on iPhone? Shortcuts app → Automation → Time of Day → Show Notification.</p>
      </div>
      <div class="row wrap-row">
        <button class="btn sm" data-export>Export backup</button>
        <label class="btn sm" style="margin:0">Import backup<input type="file" accept="application/json" data-import hidden></label>
        <span class="spacer"></span>
        <button class="btn sm ghost" data-reset style="color:var(--accent)">Reset course progress</button>
      </div>
      <p class="small muted" style="margin:0">Course progress is saved on this device${accountsOn() ? ", and in your account when you sign in (below)" : ""}. Export now and then to keep a copy.</p>
      <p class="small muted" style="margin:0">Your notebook, One more turn marks and Listening room choices and notes stay in this browser. Course backups, sync and resets leave them out.</p>
      <div><button class="btn sm ghost" data-clear-practice style="color:var(--accent)">Clear scene marks and listening data</button></div>
    </div>
  </section>`;
}

// ------------------------------------------------------------------ DAILY (one tap: reviews, new phrases, listening and speaking in one queue)
let dailyTimer = null;
function startDaily() {
  const steps = buildSession({ cards: state.cards, items: allItems().filter((it) => it.batch !== "catch" || state.catches.some((c) => `c-${c.id}` === it.id && c.english)), newLeft: state.settings.newPerDay - learnedToday(), today: today() });
  go("daily", { session: { steps, i: 0, picked: null, revealed: false, noAudio: false, retried: new Set(), right: 0, asked: 0, fresh: 0, had: new Set(milestones(batches, state.cards).filter((m) => m.done).map((m) => m.id)) } });
  openStep(session);
}
async function openStep(s) {
  clearTimeout(dailyTimer);
  while (s.steps[s.i] && !itemOf(s.steps[s.i].id)) s.i++; // a caught word deleted on another device
  const step = s.steps[s.i];
  s.picked = null; s.revealed = false; s.enter = true; s.shownAt = Date.now();
  if (step?.kind === "hear") s.choices = choicesFor(itemOf(step.id), allItems());
  render();
  window.scrollTo(0, 0);
  if (!step) return announce("Session done.");
  if (step.kind === "say") return announce(`Say it in Japanese: ${itemOf(step.id).english}`);
  const ok = await speak(itemOf(step.id));
  if (!ok && !jaVoice && session === s && s.steps[s.i] === step && !s.noAudio) { s.noAudio = true; render(); }
}
// Record the answer. A missed card comes back once, at the end of the session.
function answerStep(s, right) {
  const step = s.steps[s.i];
  if (step.extra) bump("practiced");
  else { state.cards[step.id] = schedule(state.cards[step.id] || newCard(), right ? 4 : 1); bump("reviews"); }
  if (!s.retried.has(step.id)) { s.asked++; if (right) s.right++; }
  if (!right && !s.retried.has(step.id)) { s.retried.add(step.id); s.steps.push({ ...step }); }
  save();
}
function nextStep(s) { s.i++; openStep(s); }
function viewDaily() {
  const s = session, step = s.steps[s.i];
  if (!step) return viewDailyDone(s);
  const it = itemOf(step.id);
  if (!it) { setTimeout(() => { if (session === s && s.steps[s.i] === step) nextStep(s); }); return ""; } // a sync removed it mid-session; openStep skips it
  const enter = s.enter ? " enter" : "";
  s.enter = false;
  const play = it.ja ? playControlsHTML(it.id) : "";
  const top = `<div class="row session-top"><button class="btn sm ghost" data-go="home" aria-label="Stop for now">✕</button><div class="progress" style="flex:1" role="progressbar" aria-label="Session progress" aria-valuemin="0" aria-valuemax="${s.steps.length}" aria-valuenow="${s.i}"><i style="width:${(s.i / s.steps.length) * 100}%"></i></div></div>`;
  const both = `<div class="romaji">${esc(it.romaji)}</div><div class="english">${esc(it.english)}</div>${wordsHTML(it)}${askHTML(it)}`;
  if (step.kind === "new") return `${top}
  <div class="card flash${enter}"><span class="tag good new-tag">new</span>${play}${both}<div class="hint">Listen, then say it out loud twice.</div></div>
  <div class="stack actions"><button class="btn primary block big" data-daily-new="4">I said it</button><button class="btn block ghost" data-daily-new="5">I already know this one</button></div>`;
  if (step.kind === "hear") {
    s.choices ||= choicesFor(it, allItems()); // the first screen is drawn before openStep picks them
    const answered = s.picked !== null, right = s.picked === step.id;
    return `${top}
  <div class="card flash${enter}">${play}${answered || s.noAudio ? `<div class="romaji">${esc(it.romaji)}</div>` : ""}${answered ? wordsHTML(it) + askHTML(it) : ""}
    <div class="hint${answered ? (right ? " yes" : " no") : ""}">${answered ? (right ? "Right!" : "Not quite. It comes back at the end.") : s.noAudio ? "No Japanese voice here, so read it. What does it mean?" : "What does it mean?"}</div></div>
  <div class="choices" role="group" aria-label="Meanings">${s.choices.filter((cid) => itemOf(cid)).map((cid) => `<button class="btn block ${!answered ? "" : cid === step.id ? "right" : cid === s.picked ? "wrong" : ""}" data-daily-pick="${cid}" ${answered ? "disabled" : ""}>${esc(itemOf(cid).english)}</button>`).join("")}</div>
  ${answered ? `<div class="actions"><button class="btn primary block big" data-daily-next>Next</button></div>` : ""}`;
  }
  return `${top}
  <div class="card flash${enter}">${s.revealed ? `${both}${it.ja ? `<button class="play sm" style="margin:6px auto 0" data-play="${it.id}" aria-label="Play audio">${PLAY}</button>` : ""}` : `<div class="say-front">${esc(it.english)}</div><div class="hint">Say it in Japanese, out loud.</div>`}</div>
  <div class="actions">${s.revealed ? `<div class="grades two"><button class="btn again" data-daily-said="0">Missed it</button><button class="btn primary" data-daily-said="1">Got it</button></div>` : `<button class="btn primary block big" data-daily-reveal>Check</button>`}</div>`;
}
const ANCHORS = ["After my morning coffee", "On the train", "At lunch", "Before bed"];
const anchorPicker = () => `<div class="row wrap-row" role="group" aria-label="When I practise">${ANCHORS.map((a) => `<button class="btn sm" data-anchor="${a}" aria-pressed="${state.settings.anchor === a}">${a}</button>`).join("")}</div>`;
function viewDailyDone(s) {
  const st = streakInfo(activeOn, today());
  const won = milestones(batches, state.cards).filter((m) => m.done && !s.had.has(m.id));
  const facts = [s.asked ? `${s.right} of ${s.asked} right the first time` : "", s.fresh ? `${s.fresh} new phrase${s.fresh === 1 ? "" : "s"}` : ""].filter(Boolean).join(" · ");
  return `<div class="stack">
  <div class="card empty finish"><span class="sun" aria-hidden="true"></span><b>Yatta! That's today.</b>${facts}
    <div class="streak-line">🔥 ${st.days} day${st.days === 1 ? "" : "s"}</div></div>
  ${won.map((m) => `<div class="card won"><div class="small">New: you can</div><b>${esc(m.can)}</b></div>`).join("")}
  ${missionHTML()}
  ${state.settings.anchor ? "" : `<section class="card stack"><b>When will you do this tomorrow?</b><p class="small muted" style="margin:0">Tying it to something you already do is what makes it stick.</p>${anchorPicker()}</section>`}
  <button class="btn primary block big" data-go="home">Done</button>
  <button class="btn block ghost" data-daily>One more round</button></div>`;
}

// ------------------------------------------------------------------ PRACTICE TAB (everything beyond the daily session)
function viewLearn() {
  if (session?.batch) return viewLearnCard();
  const left = Math.max(0, state.settings.newPerDay - learnedToday());
  const learnedListen = learnedListenIds().length, due = dueIds().length;
  const latestTest = state.tests.at(-1);
  return `
  <h2>Practice</h2>
  <p class="sub">Extra practice, whenever you want it.</p>
  <div class="modes">
    ${modeHTML("words", "Notebook", "Questions & notes", 'data-book=""')}
    ${modeHTML("listen", "Hands-free", "Listen & repeat", "data-walk")}
    <a class="mode m-shadow" href="practice/speak.html">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h12v9H9l-5 4zM19 8h2v13l-5-4h-5"/></svg>
      <b>One more turn</b><span>Answer out loud</span>
    </a>
    <a class="mode m-review" href="practice/listen.html">
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 10v4m4-9v14m5-12v10m5-14v18m4-11v4"/></svg>
      <b>Listening room</b><span>Compare voices</span>
    </a>
    ${modeHTML("blind", "Blind Ear", "No choices · decode", `data-go="blind"`)}
    ${modeHTML("reflex", "Konbini Reflex", `${REFLEX_SCENARIOS.length} real counters`, `data-go="reflex"`)}
    ${modeHTML("review", "Review", due ? `${due} due` : "All caught up", `data-go="review"`)}
    ${modeHTML("shadow", "Shadowing", "Repeat out loud", `data-go="speak"`)}
    ${modeHTML("listen", "Quiz (4 choices)", learnedListen >= 2 ? `${learnedListen} words` : "Learn 2 words first", `data-practice="learned" ${learnedListen >= 2 ? "" : "disabled"}`)}
    ${modeHTML("words", "Word list", `${items.size} phrases`, `data-go="words"`)}
    ${modeHTML("test", "Level test", latestTest ? `${latestTest.level?.label || "Done"} · ${latestTest.scores?.overall?.pct ?? 0}%` : `Rank across ${batches.length} lessons`, `data-go="test"`, " wide")}
  </div>
  <h3>Lessons</h3>
  <p class="sub small">${left ? `${left} new card${left === 1 ? "" : "s"} left in today's limit.` : "Today's new cards are done. Extra is fine, but reviews matter more."}</p>
  <ul class="lessons">
    ${batches.map((b, n) => { const p = batchProgress(b); return `
      <li><button class="lesson" data-learn="${b.id}">
        <span class="tile c${n % 6}" aria-hidden="true">${esc(b.icon)}</span>
        <span class="t"><b>${esc(b.title)}</b><span>${b.list === "speak" ? "Speaking" : "Listening"} · ${p.done ? "all learned" : p.n ? `${p.n} of ${p.total} learned` : `${p.total} phrases`}</span>
          <span class="progress" aria-hidden="true"><i style="width:${(p.n / p.total) * 100}%"></i></span></span>
        <span class="get" aria-hidden="true">${p.done ? "✓" : p.n ? "Go on" : "Start"}</span>
      </button>${b.list === "listen" ? `<button class="btn sm ghost quiz" data-practice="${b.id}" aria-label="Quiz: ${esc(b.title)}">Quiz</button>` : ""}</li>`; }).join("")}
  </ul>`;
}
const MODE_ICONS = {
  blind: '<path d="M6 10a6 6 0 0 1 12 0c0 4-2.5 5.5-3.5 7.5-.5 1-1.3 1.5-2.3 1.5-1.4 0-2.2-1-2.2-2.2M10 10a2 2 0 0 1 4 0c0 1.4-1 2-1.5 3"/>',
  reflex: '<path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z"/>',
  review: '<path d="M20 12a8 8 0 1 1-2.3-5.6M20 4v5h-5"/>',
  shadow: '<path d="M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3zM5 11a7 7 0 0 0 14 0M12 18v3"/>',
  listen: '<path d="M4 14v-2a8 8 0 0 1 16 0v2M4 14h3v6H5a1 1 0 0 1-1-1zM20 14h-3v6h2a1 1 0 0 0 1-1z"/>',
  words: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zM9 8h6M9 12h6"/>',
  test: '<path d="M9 11l3 3 8-8M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9"/>',
};
const modeHTML = (kind, title, sub, attrs, extra = "") => `<button class="mode m-${kind}${extra}" ${attrs}><svg viewBox="0 0 24 24" aria-hidden="true">${MODE_ICONS[kind]}</svg><b>${title}</b><span>${sub}</span></button>`;
function startLearn(batchId) {
  const b = batches.find((x) => x.id === batchId);
  const fresh = b.items.filter((it) => !state.cards[it.id]).map((it) => it.id);
  const queue = fresh.length ? fresh : b.items.map((it) => it.id); // a finished batch can be browsed again
  go("learn", { session: { batch: b.id, queue, i: 0, browsing: !fresh.length } });
  speak(itemOf(queue[0]));
}
function viewLearnCard() {
  const { batch, queue, i, browsing } = session;
  const b = batches.find((x) => x.id === batch);
  if (i >= queue.length) {
    return `<div class="card empty"><b>Batch done 🎉</b>${browsing ? "Nothing new here." : `${queue.length} card${queue.length === 1 ? "" : "s"} added to review.`}
      <div class="stack" style="margin-top:16px"><button class="btn primary block" data-go="review">Review them now</button><button class="btn block" data-go="learn">Back to batches</button></div></div>`;
  }
  const it = itemOf(queue[i]);
  return `
  <div class="row"><button class="btn sm ghost" data-go="learn">← Batches</button><span class="spacer"></span><span class="muted small">${esc(b.title)} · ${i + 1}/${queue.length}</span></div>
  <div class="card flash" style="margin-top:10px">
    <button class="play" data-play="${it.id}" aria-label="Play audio">${PLAY}</button>
    <div class="romaji">${esc(it.romaji)}</div>
    <div class="english">${esc(it.english)}</div>${wordsHTML(it)}${askHTML(it)}
    <div class="hint">Say it out loud twice after the audio.</div>
  </div>
  <div class="stack" style="margin-top:12px">
    ${browsing
      ? `<button class="btn primary block" data-learn-next>Next</button>`
      : `<button class="btn primary block" data-learn-add>Got it → add to review</button><button class="btn block ghost" data-learn-skip>Skip for now</button>`}
  </div>`;
}

// ------------------------------------------------------------------ REVIEW
function viewReview() {
  if (!session?.queue) {
    const q = shuffle(dueIds());
    session = { queue: q, i: 0, revealed: false, done: 0, dir: null };
  }
  const { queue, i, revealed } = session;
  if (i >= queue.length) {
    const more = dueIds().length;
    return `<div class="card empty"><b>${session.done ? `Nice: ${session.done} review${session.done === 1 ? "" : "s"} done` : "Nothing due"}</b>
      ${more ? `${more} card${more === 1 ? "" : "s"} you missed are back for another pass.` : "Come back tomorrow, or learn something new."}
      <div class="stack" style="margin-top:16px">${more ? `<button class="btn primary block" data-review-again>Go again</button>` : ""}<button class="btn block" data-go="${nextBatch() ? "learn" : "speak"}">${nextBatch() ? "Learn new cards" : "Shadow out loud"}</button></div></div>`;
  }
  const id = queue[i];
  const it = itemOf(id);
  const s = state.settings.direction;
  const dir = session.dir ||= (s === "mix" ? (Math.random() < 0.5 ? "listen" : "speak") : s);
  const listenFront = dir === "listen" && it.ja;
  const front = listenFront
    ? `${playControlsHTML(id)}<div class="hint">What does it mean?</div>`
    : `<div class="english" style="font-size:24px;color:var(--ink)">${esc(it.english)}</div><div class="hint">Say it in Japanese, out loud.</div>`;
  const back = `
    <div class="romaji">${esc(it.romaji)}</div>
    <div class="english">${esc(it.english)}</div>${wordsHTML(it)}${askHTML(it)}
    ${it.ja ? `<button class="play sm" style="margin:6px auto 0" data-play="${id}" aria-label="Play audio">${PLAY}</button>` : `<div class="hint">No audio for your own words</div>`}`;
  const c = state.cards[id];
  const preview = (g) => { const n = schedule(c, g); return g < 3 ? "again" : n.interval === 1 ? "1 day" : `${n.interval} days`; };
  return `
  <div class="counter">${i + 1} of ${queue.length}</div>
  <div class="card flash">${revealed ? back : front}</div>
  <div style="margin-top:12px">
    ${revealed
      ? `<div class="grades">
          <button class="btn again" data-grade="1">Again<small>${preview(1)}</small></button>
          <button class="btn" data-grade="3">Hard<small>${preview(3)}</small></button>
          <button class="btn" data-grade="4">Good<small>${preview(4)}</small></button>
          <button class="btn" data-grade="5">Easy<small>${preview(5)}</small></button>
        </div>`
      : `<button class="btn primary block" data-reveal>Show answer</button>`}
  </div>`;
}

// ------------------------------------------------------------------ SPEAK (shadowing)
let speakTimer = null;
function viewSpeak() {
  if (!session?.queue) {
    const learnedSpeak = [...items.values()].filter((it) => it.list === "speak" && state.cards[it.id]);
    return `
    <button class="btn sm ghost" data-go="learn">← Practice</button>
    <h2>Shadowing</h2>
    <p class="sub">Hear a phrase, then say it right away. Copy the rhythm and the melody, not just the sounds.</p>
    <div class="stack">
      <button class="btn primary block" data-shadow="learned" ${learnedSpeak.length ? "" : "disabled"}>Shadow my learned phrases (${learnedSpeak.length})</button>
      ${learnedSpeak.length ? "" : `<p class="small muted center" style="margin:0">Learn a speak batch first, or pick one below.</p>`}
      <h3>Or a batch</h3>
      <ul class="list">${batches.filter((b) => b.list === "speak").map((b) => `<li><button class="batch-btn" data-shadow="${b.id}"><span class="t"><b>${esc(b.title)}</b><span>${b.items.length} phrases</span></span><span class="tag">play</span></button></li>`).join("")}</ul>
    </div>`;
  }
  const { queue, i, phase } = session;
  if (i >= queue.length) {
    return `<div class="card empty"><b>Session done 🗣️</b>${session.nailed} nailed, ${session.close} close, ${session.again} to redo.
      <div class="stack" style="margin-top:16px"><button class="btn primary block" data-shadow-restart>Again</button><button class="btn block" data-go="speak">Pick another set</button></div></div>`;
  }
  const it = itemOf(queue[i]);
  const statusText = { listen: "Listen…", turn: "Your turn: say it now", rate: "How did that go?" }[phase] || "";
  return `
  <div class="row"><button class="btn sm ghost" data-go="speak">← Sets</button><span class="spacer"></span><span class="muted small">${i + 1}/${queue.length}</span></div>
  <div class="card flash" style="margin-top:10px">
    <div class="romaji">${esc(it.romaji)}</div>
    <div class="english">${esc(it.english)}</div>
    ${phase === "rate" ? askHTML(it) : ""}
    <div class="status" style="color:${phase === "turn" ? "var(--good)" : "var(--muted)"}">${statusText}</div>
    <div class="turn ${phase === "turn" ? "run" : ""}" style="--dur:${session.dur}ms"><i style="${phase === "rate" ? "transform:scaleX(1)" : ""}"></i></div>
  </div>
  <div class="stack" style="margin-top:12px">
    ${phase === "rate"
      ? `<div class="grades" style="grid-template-columns:repeat(3,1fr)">
           <button class="btn again" data-shadow-rate="again">Again</button>
           <button class="btn" data-shadow-rate="close">Close</button>
           <button class="btn" data-shadow-rate="nailed">Nailed it</button></div>
         <button class="btn block ghost" data-shadow-replay>Hear it again</button>`
      : `<button class="btn block ghost" data-shadow-skip>Skip</button>`}
  </div>`;
}
function startShadow(source) {
  const ids = source === "learned"
    ? shuffle([...items.values()].filter((it) => it.list === "speak" && state.cards[it.id]).map((it) => it.id)).slice(0, 15)
    : batches.find((b) => b.id === source).items.map((it) => it.id);
  go("speak", { session: { source, queue: ids, i: 0, phase: "listen", dur: 3000, nailed: 0, close: 0, again: 0 } });
  runShadow();
}
async function runShadow() {
  const s = session;
  if (!s || tab !== "speak" || s.i >= s.queue.length) return;
  const it = itemOf(s.queue[s.i]);
  s.phase = "listen"; render();
  const t0 = performance.now();
  const ok = await speak(it);
  if (session !== s) return; // left the screen mid-phrase
  const said = ok ? performance.now() - t0 : it.romaji.length * 110;
  s.dur = Math.round(Math.min(9000, Math.max(1800, said * 1.6 + 600)));
  s.phase = "turn"; render();
  speakTimer = setTimeout(() => { if (session === s) { s.phase = "rate"; render(); } }, s.dur);
}

// ------------------------------------------------------------------ PRACTICE (listen lists: hear it, pick the meaning)
const listenItems = () => [...items.values()].filter((it) => it.list === "listen");
const learnedListenIds = () => listenItems().filter((it) => state.cards[it.id]).map((it) => it.id);
const practiceChoices = (id) => choicesFor(itemOf(id), listenItems());
function startPractice(source) {
  const ids = source === "learned"
    ? shuffle(learnedListenIds()).slice(0, 15)
    : shuffle(batches.find((b) => b.id === source).items.map((it) => it.id));
  const s = { source, queue: ids, i: 0, choices: practiceChoices(ids[0]), picked: null, right: 0, missed: 0, retried: new Set(), noAudio: false };
  go("practice", { session: s });
  playPractice(s);
}
async function playPractice(s) {
  const ok = await speak(itemOf(s.queue[s.i]));
  // speak() also resolves false when a newer utterance cancels this one (replay, Next), so only
  // a missing Japanese voice means "no audio".
  if (!ok && !jaVoice && session === s && !s.noAudio) { s.noAudio = true; render(); }
}
function viewPractice() {
  const s = session;
  const back = `<button class="btn sm ghost" data-go="learn">← Batches</button>`;
  if (!s?.queue) return `${back}<div class="card empty" style="margin-top:10px"><b>Pick a list to practice</b>Listen batches are on the Practice tab.</div>`;
  const { queue, i, picked, choices } = s;
  if (i >= queue.length) {
    return `<div class="card empty"><b>Practice done 👂</b>${s.right} right the first time${s.missed ? `, ${s.missed} missed (each came back once)` : ""}.
      <div class="stack" style="margin-top:16px"><button class="btn primary block" data-practice="${esc(s.source)}">Again</button><button class="btn block" data-go="learn">Back to batches</button></div></div>`;
  }
  const id = queue[i];
  const it = itemOf(id);
  const answered = picked !== null;
  return `
  <div class="row">${back}<span class="spacer"></span><span class="muted small">${i + 1}/${queue.length}</span></div>
  <div class="card flash" style="margin-top:10px">
    ${playControlsHTML(id)}
    ${answered || s.noAudio ? `<div class="romaji">${esc(it.romaji)}</div>` : ""}
    ${answered ? askHTML(it) : ""}
    <div class="hint">${answered ? (picked === id ? "Right." : "Not quite: listen once more.") : s.noAudio ? "No Japanese voice here, so read it instead. What does it mean?" : "What does it mean?"}</div>
  </div>
  <div class="choices" role="group" aria-label="Meanings">
    ${choices.map((cid) => {
      const c = itemOf(cid);
      const cls = !answered ? "" : cid === id ? "right" : cid === picked ? "wrong" : "";
      return `<button class="btn block ${cls}" data-pick="${cid}" ${answered ? "disabled" : ""}>${esc(c.english)}</button>`;
    }).join("")}
  </div>
  ${answered ? `<button class="btn primary block" style="margin-top:12px" data-practice-next>Next</button>` : ""}`;
}

// ------------------------------------------------------------------ WORD LIST (look anything up, hear it)
const WORDS_1000 = "https://claude.ai/artifact/WSmEH7KhvmzMxCizxd5Xat"; // private: opens only for the owner's claude.ai account
function viewWords() {
  return `
  <button class="btn sm ghost" data-go="learn">← Practice</button>
  <h2>Word list</h2>
  <p class="sub">Every phrase in the app, with the common words inside it.</p>
  <input id="word-q" type="search" aria-label="Search romaji or English" placeholder="Search romaji or English" autocomplete="off" autocapitalize="none" data-word-search>
  <p class="small muted" id="word-count" role="status">${items.size} phrases</p>
  <button type="button" class="btn block" data-clear-words hidden>Clear search</button>
  ${batches.map((b) => `<section data-word-group><h3>${esc(b.title)}</h3><ul class="list">${b.items.map((it) => `
    <li data-find="${esc(wordSearchText(`${it.romaji} ${it.english} ${it.words || ""}`))}"><button class="play sm" data-play="${it.id}" aria-label="Play ${esc(it.romaji)}">${PLAY}</button>
      <span class="t"><b>${esc(it.romaji)}</b><span>${esc(it.english)}</span>${it.words ? `<span class="words">${esc(it.words)}</span>` : ""}${askHTML(it)}</span>${state.cards[it.id] ? `<span class="tag good">learned</span>` : ""}</li>`).join("")}</ul></section>`).join("")}
  <section class="card" style="margin-top:22px"><b>The 1,000 most spoken words</b><p class="small muted" style="margin:4px 0 12px">The owner's full study list, in order of use. It opens on claude.ai and needs the owner's sign-in.</p>
    <a class="btn block" href="${WORDS_1000}" target="_blank" rel="noopener noreferrer">Open the 1,000 list</a></section>`;
}
function filterWords(q) {
  const matches = phraseMatcher(q);
  let n = 0;
  for (const g of $view.querySelectorAll("[data-word-group]")) {
    let any = false;
    for (const li of g.querySelectorAll("li")) { const hit = matches(li.dataset.find); li.hidden = !hit; if (hit) { any = true; n++; } }
    g.hidden = !any;
  }
  document.getElementById("word-count").textContent = n
    ? `${n} phrase${n === 1 ? "" : "s"}`
    : "No matches. Try just one word in romaji or English.";
  $view.querySelector("[data-clear-words]").hidden = n > 0;
}

// ------------------------------------------------------------------ LEVEL TEST (placement check across b1-b23 + stretch)
function testAudioTarget(q) {
  if (q.kind === "stretch-ear") return { id: q.itemId, audio: q.audio, ja: q.ja, romaji: q.romaji, english: q.english };
  return itemOf(q.itemId);
}
function startLevelTest() {
  const s = { stage: "run", i: 0, answers: [], choices: [], picked: null, usedHint: false, revealed: false, noAudio: false, buildSaved: false, earComfort: "", goalNote: "", shownAt: Date.now() };
  go("test", { session: s });
  openTestStep(s);
}
async function openTestStep(s) {
  const q = PLACEMENT_QUESTIONS[s.i];
  s.picked = null; s.usedHint = false; s.revealed = false; s.noAudio = false; s.buildSaved = false; s.enter = true; s.shownAt = Date.now();
  s.choices = q && (q.kind === "ear" || q.kind === "stretch-ear") ? buildPlacementChoices(q, allItems()) : [];
  render();
  window.scrollTo(0, 0);
  if (!q) return announce("Final check-in.");
  if (q.kind === "ear" || q.kind === "stretch-ear") {
    const ok = await speak(testAudioTarget(q));
    if (!ok && !jaVoice && session === s && s.i === PLACEMENT_QUESTIONS.indexOf(q) && !s.noAudio) { s.noAudio = true; render(); }
  } else if (q.kind === "speak") {
    const it = itemOf(q.itemId);
    if (it) announce(`Say it in Japanese: ${it.english}`);
  }
}
function viewTest() {
  if (session?.stage === "run") return viewTestRun(session);
  const selected = (session?.selectedId && state.tests.find((t) => String(t.id) === String(session.selectedId))) || state.tests.at(-1) || null;
  return `
  <button class="btn sm ghost" data-go="learn">← Practice</button>
  <h2>Level test</h2>
  ${selected ? viewTestResults(selected) : viewTestIntro()}`;
}
function viewTestIntro() {
  return `
  <p class="sub">See where you rank across all ${batches.length} lessons so we can tailor the app to you.</p>
  <section class="card stack">
    <b>How it works (~4 minutes)</b>
    <ul class="pt-list">
      <li><b>15 ear checks</b> — hear real Japanese across Tiers 1–5 and tap the meaning (romaji hint or skip anytime).</li>
      <li><b>6 speaking checks</b> — say a phrase out loud, check the answer, and rate how smooth it felt.</li>
      <li><b>2 conversation stretches</b> — one natural-speed clip and one casual sentence beyond the current lessons.</li>
    </ul>
    <p class="small muted" style="margin:0">No guessing needed — tapping "Not sure" gives the clearest picture. Your answers save automatically on this device${accountsOn() ? " and sync to your account" : ""} without changing your review cards.</p>
    <button class="btn primary block big" data-test-start>Start level test</button>
  </section>`;
}
function viewTestResults(res) {
  const comfort = EAR_COMFORT.find((c) => c.id === res.earComfort)?.label || "Not set";
  const build = res.answers?.find((a) => a.kind === "stretch-build");
  const past = [...state.tests].reverse();
  return `
  <p class="sub">Saved ${esc(res.day)} · ready to tailor your lessons.</p>
  <div class="stack">
    <section class="card stack">
      <div class="row">
        <span class="tag good">${esc(res.level?.label || "Ranked")}</span>
        <span class="spacer"></span>
        <span class="muted small">Start: ${esc(res.level?.startBatch || "b1")}</span>
      </div>
      <div class="pt-kpis">
        <div><b>${res.scores?.overall?.pct ?? 0}%</b><span class="muted small">Overall (${res.scores?.overall?.right ?? 0}/${res.scores?.overall?.total ?? 0})</span></div>
        <div><b>${res.scores?.ear?.pct ?? 0}%</b><span class="muted small">By ear (${res.scores?.ear?.hintsUsed ?? 0} hints)</span></div>
        <div><b>${res.scores?.speak?.nailed ?? 0}/${res.scores?.speak?.total ?? 0}</b><span class="muted small">Smooth speak</span></div>
      </div>
      <p class="small" style="margin:0">${esc(res.level?.summary || "")}</p>
      <div class="stack pt-tiers">
        ${(res.scores?.byTier || []).map((t) => `
          <div>
            <div class="row small"><b>T${t.tier} · ${esc(t.name)}</b><span class="spacer"></span><span class="muted">${t.right}/${t.total} (${t.pct}%)</span></div>
            <div class="progress" aria-hidden="true" style="margin-top:5px"><i style="width:${t.pct}%"></i></div>
          </div>`).join("")}
      </div>
      <p class="small muted" style="margin:0">Normal-speed ear comfort: <b>${esc(comfort)}</b>${res.goalNote ? ` · Focus: "${esc(res.goalNote)}"` : ""}</p>
      <div class="stack">
        <button class="btn primary block" data-test-copy="${esc(res.id)}">Copy results to share</button>
        <div class="row">
          <button class="btn block" data-test-start>Retake test</button>
          <button class="btn block ghost" data-export>Export backup</button>
        </div>
      </div>
    </section>

    <details class="card">
      <summary>Answer breakdown (${res.answers?.length || 0} items)</summary>
      <ul class="list" style="margin-top:12px">
        ${(res.answers || []).map((a) => {
          const it = itemOf(a.itemId);
          const qDef = PLACEMENT_QUESTIONS.find((x) => x.q === a.q);
          const label = a.kind === "stretch-build" ? (qDef?.prompt || "Stretch sentence") : (it?.romaji || qDef?.romaji || a.itemId);
          const sub = a.kind === "stretch-build"
            ? (a.response ? `Your try: ${a.response}` : "Skipped")
            : `${it?.english || qDef?.english || ""}${a.usedHint ? " · used romaji hint" : ""}`;
          const good = a.result === "right" || a.result === "nailed";
          const tag = a.kind === "stretch-build" ? (a.response ? "saved" : "skip") : a.result;
          return `<li><span class="t"><b>${esc(label)}</b><span>${esc(sub)}</span></span><span class="tag${good ? " good" : ""}">${esc(tag)}</span></li>`;
        }).join("")}
      </ul>
      ${build?.response ? `<p class="small muted" style="margin:10px 0 0">Example for stretch sentence: <b>${esc(PLACEMENT_QUESTIONS.find((x) => x.q === build.q)?.sample || "")}</b></p>` : ""}
    </details>

    ${past.length > 1 ? `<section class="card stack"><b>Past attempts (${past.length})</b><ul class="list">${past.map((t) => `
      <li><button class="batch-btn" data-test-view="${esc(t.id)}"><span class="t"><b>${esc(t.day)} · ${esc(t.level?.label || "Ranked")}</b><span>${t.scores?.overall?.pct ?? 0}% overall · ${t.scores?.ear?.pct ?? 0}% by ear</span></span><span class="tag${String(t.id) === String(res.id) ? " good" : ""}">${String(t.id) === String(res.id) ? "viewing" : "open"}</span></button></li>`).join("")}</ul></section>` : ""}
  </div>`;
}
function viewTestRun(s) {
  const totalSteps = PLACEMENT_QUESTIONS.length + 1; // +1 for the final ear check-in
  const q = PLACEMENT_QUESTIONS[s.i];
  const enter = s.enter ? " enter" : "";
  s.enter = false;
  const partLabel = !q ? "Final check-in" : q.part === "ear" ? `Ear check · Tier ${q.tier}` : q.part === "speak" ? `Speaking · Tier ${q.tier}` : "Conversation stretch";
  const top = `<div class="row session-top"><button class="btn sm ghost" data-test-exit aria-label="Exit level test">✕</button><div class="progress" style="flex:1" role="progressbar" aria-label="Level test progress" aria-valuemin="0" aria-valuemax="${totalSteps}" aria-valuenow="${s.i}"><i style="width:${(s.i / totalSteps) * 100}%"></i></div><span class="muted small">${Math.min(s.i + 1, totalSteps)}/${totalSteps}</span></div>`;

  if (!q) {
    return `${top}
    <div class="card stack${enter}">
      <span class="tag good" style="align-self:flex-start">${partLabel}</span>
      <b style="font-size:20px">How does normal-speed Japanese feel to your ears right now?</b>
      <div class="pt-comfort" role="group" aria-label="Normal-speed ear comfort">
        ${EAR_COMFORT.map((c) => `<button class="btn" data-test-comfort="${c.id}" aria-pressed="${s.earComfort === c.id}">${esc(c.label)}</button>`).join("")}
      </div>
      <div>
        <label for="pt-goal-note">Anything specific you want the app to focus on? (optional)</label>
        <textarea id="pt-goal-note" data-test-goal placeholder="e.g. ordering food, fast casual talk with friends, pitch, travel">${esc(s.goalNote)}</textarea>
      </div>
    </div>
    <div class="actions"><button class="btn primary block big" data-test-finish>Finish & save results</button></div>`;
  }

  if (q.kind === "ear" || q.kind === "stretch-ear") {
    const it = testAudioTarget(q);
    const answered = s.picked !== null;
    const rightChoice = s.choices.find((c) => c.ok);
    const isRight = answered && rightChoice && s.picked === rightChoice.id;
    const isSkip = s.picked === "__skip__";
    return `${top}
    <div class="card flash${enter}">
      <span class="tag new-tag">${esc(partLabel)}</span>
      <div class="play-row">
        <button class="play" data-play-test aria-label="Play normal speed">${PLAY}</button>
        <button class="btn sm slow-btn" data-play-test-slow aria-label="Play slowly at 0.7x speed">0.7× Slow</button>
      </div>
      ${answered || s.usedHint || s.noAudio ? `<div class="romaji${q.kind === "stretch-ear" ? " pt-long" : ""}">${esc(it.romaji)}</div>` : `<button class="btn sm ghost" style="margin:0 auto" data-test-hint>Show romaji hint</button>`}
      ${answered ? wordsHTML(it) + (items.has(it.id) ? askHTML(it) : "") : ""}
      <div class="hint${answered ? (isRight ? " yes" : " no") : ""}">${answered ? (isRight ? "Got it!" : isSkip ? "Skipped — good to know." : "Not quite — listen once more.") : s.noAudio ? "Audio unavailable — read the romaji. What does it mean?" : "Listen and pick the meaning."}</div>
    </div>
    <div class="choices" role="group" aria-label="Meanings">
      ${s.choices.map((c) => {
        const cls = !answered ? "" : c.ok ? "right" : c.id === s.picked ? "wrong" : "";
        return `<button class="btn block ${cls}" data-test-pick="${esc(c.id)}" ${answered ? "disabled" : ""}>${esc(c.text)}</button>`;
      }).join("")}
      ${!answered ? `<button class="btn block ghost" data-test-skip>Not sure (skip)</button>` : ""}
    </div>
    ${answered ? `<div class="actions"><button class="btn primary block big" data-test-next>Next</button></div>` : ""}`;
  }

  if (q.kind === "speak") {
    const it = itemOf(q.itemId);
    return `${top}
    <div class="card flash${enter}">
      <span class="tag new-tag">${esc(partLabel)}</span>
      ${s.revealed
        ? `<div class="romaji">${esc(it.romaji)}</div><div class="english">${esc(it.english)}</div>${wordsHTML(it)}${askHTML(it)}<button class="play sm" style="margin:6px auto 0" data-play-test aria-label="Play audio">${PLAY}</button>`
        : `<div class="say-front">${esc(it.english)}</div><div class="hint">Say it in Japanese out loud, then check.</div>`}
    </div>
    <div class="actions">
      ${s.revealed
        ? `<div class="grades" style="grid-template-columns:repeat(3,1fr)">
             <button class="btn again" data-test-rate="miss">Couldn't</button>
             <button class="btn" data-test-rate="close">Close</button>
             <button class="btn primary" data-test-rate="nailed">Smooth</button>
           </div>`
        : `<button class="btn primary block big" data-test-reveal>Check</button>`}
    </div>`;
  }

  // stretch-build (free-form casual sentence)
  const savedAns = s.answers.find((a) => a.q === q.q);
  return `${top}
  <div class="card stack${enter}">
    <span class="tag" style="align-self:flex-start">${esc(partLabel)}</span>
    <b style="font-size:20px">How would you casually say to a friend:</b>
    <div class="say-front" style="margin:4px 0">"${esc(q.prompt)}"</div>
    ${s.buildSaved
      ? `<div class="pt-sample"><div class="small muted">Your try</div><b>${esc(savedAns?.response || "(skipped)")}</b><div class="small muted" style="margin-top:10px">One natural way</div><b>${esc(q.sample)}</b></div>`
      : `<div><label for="pt-build-input">Type your romaji guess (rough is fine)</label><textarea id="pt-build-input" autocomplete="off" autocapitalize="none" placeholder="e.g. Ashita ..."></textarea></div>`}
  </div>
  <div class="actions stack">
    ${s.buildSaved
      ? `<button class="btn primary block big" data-test-next>Continue</button>`
      : `<button class="btn primary block big" data-test-build>Save & see example</button><button class="btn block ghost" data-test-build-skip>Skip — couldn't build it</button>`}
  </div>`;
}
function testAct(d) {
  const s = session;
  if (tab !== "test" || s?.stage !== "run") return;
  if ("testExit" in d) {
    if (s.answers.length && !confirm("Leave the level test? Unfinished answers won't be saved.")) return;
    return go("test");
  }
  const q = PLACEMENT_QUESTIONS[s.i];
  if ("playTest" in d && q) { speak(testAudioTarget(q)); return; }
  if ("playTestSlow" in d && q) { speak(testAudioTarget(q), { rate: SLOW_RATE }); return; }
  if ("testComfort" in d) { s.earComfort = d.testComfort; render(); return; }
  if ("testFinish" in d) {
    const goalEl = document.getElementById("pt-goal-note");
    if (goalEl) s.goalNote = goalEl.value.trim();
    const now = Date.now();
    const res = scorePlacement({ answers: s.answers, earComfort: s.earComfort, goalNote: s.goalNote, day: today(), at: now, id: now });
    state.tests.push(res);
    bump("practiced");
    const saved = save();
    accountAutoSync();
    go("test", { session: { stage: "home", selectedId: res.id } });
    if (saved) toast("Level test saved!");
    return;
  }
  if (!q || Date.now() - s.shownAt < 300) return;

  if ("testHint" in d && (q.kind === "ear" || q.kind === "stretch-ear") && s.picked === null) {
    s.usedHint = true; render(); return;
  }
  if ((d.testPick || "testSkip" in d) && (q.kind === "ear" || q.kind === "stretch-ear") && s.picked === null) {
    const isSkip = "testSkip" in d;
    if (!isSkip && !s.choices.some((c) => c.id === d.testPick)) return;
    const rightChoice = s.choices.find((c) => c.ok);
    const result = isSkip ? "skip" : (rightChoice && d.testPick === rightChoice.id ? "right" : "wrong");
    s.picked = isSkip ? "__skip__" : d.testPick;
    s.answers.push({ q: q.q, kind: q.kind, tier: q.tier, batch: q.batch, itemId: q.itemId, result, picked: isSkip ? null : d.testPick, usedHint: !!s.usedHint });
    render();
    announce(result === "right" ? "Got it." : "Not quite.");
    if (result !== "right") speak(testAudioTarget(q));
    return;
  }
  if ("testReveal" in d && q.kind === "speak" && !s.revealed) {
    s.revealed = true; s.shownAt = Date.now(); render();
    const it = itemOf(q.itemId);
    if (it) { announce(it.romaji); speak(it); }
    return;
  }
  if (d.testRate && q.kind === "speak" && s.revealed) {
    if (!["miss", "close", "nailed"].includes(d.testRate)) return;
    s.answers.push({ q: q.q, kind: q.kind, tier: q.tier, batch: q.batch, itemId: q.itemId, result: d.testRate });
    s.i++; openTestStep(s); return;
  }
  if (("testBuild" in d || "testBuildSkip" in d) && q.kind === "stretch-build" && !s.buildSaved) {
    const el = document.getElementById("pt-build-input");
    const response = "testBuildSkip" in d ? "" : String(el?.value || "").trim();
    s.answers.push({ q: q.q, kind: q.kind, tier: q.tier, batch: q.batch, itemId: q.itemId, result: response ? "answered" : "skip", response });
    s.buildSaved = true; render(); return;
  }
  if ("testNext" in d && (s.picked !== null || s.buildSaved)) {
    s.i++; openTestStep(s); return;
  }
}
async function copyPlacementResult(id) {
  const res = state.tests.find((t) => String(t.id) === String(id));
  if (!res) return;
  const text = formatPlacementReport(res);
  try {
    if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
    else throw new Error("no clipboard");
    toast("Copied! Paste it into chat when we regroup.");
  } catch {
    const ta = Object.assign(document.createElement("textarea"), { value: text });
    document.body.append(ta); ta.select();
    try { document.execCommand("copy"); toast("Copied! Paste it into chat when we regroup."); }
    catch { toast("Couldn't copy automatically — use Export backup."); }
    ta.remove();
  }
}

// ------------------------------------------------------------------ BLIND EAR (zero multiple choice — decode by ear)
function startBlind(source) {
  const queue = buildBlindQueue([...items.values()], state.cards, source, { limit: 12 });
  if (!queue.length) return toast("Learn a few cards first, or pick Real-life phrases.");
  const s = { source, queue, i: 0, revealed: false, usedSlow: false, replays: 0, fast: 0, slowOk: 0, blurred: 0, retried: new Set(), enter: true, shownAt: Date.now() };
  go("blind", { session: s });
  speak(itemOf(queue[0]));
}
function viewBlind() {
  if (!session?.queue) {
    const learnedN = [...items.values()].filter((it) => it.ja && state.cards[it.id]).length;
    return `
    <button class="btn sm ghost" data-go="learn">← Practice</button>
    <h2>Blind Ear</h2>
    <p class="sub">No multiple choice. Hear normal speed, drop to 0.7× Slow if it's a blur, then replay normal until your ear unlocks it.</p>
    <div class="stack">
      <button class="btn primary block big" data-blind="reallife">Real-life phrases (12)</button>
      <button class="btn block" data-blind="learned" ${learnedN ? "" : "disabled"}>My learned phrases (${learnedN})</button>
      <button class="btn block ghost" data-blind="all">Random mix across all ${batches.length} lessons</button>
      <h3>Or a single lesson</h3>
      <ul class="list">${batches.map((b) => `<li><button class="batch-btn" data-blind="${esc(b.id)}"><span class="t"><b>${esc(b.title)}</b><span>${b.items.length} phrases</span></span><span class="tag">drill</span></button></li>`).join("")}</ul>
    </div>`;
  }
  const s = session;
  if (s.i >= s.queue.length) {
    return `<div class="card empty"><b>Blind Ear done 👂</b>${s.fast} fast · ${s.slowOk} needed slow · ${s.blurred} blurred (retried once).
      <div class="stack" style="margin-top:16px"><button class="btn primary block" data-blind="${esc(s.source)}">Go again</button><button class="btn block" data-go="blind">Pick another set</button></div></div>`;
  }
  const it = itemOf(s.queue[s.i]);
  const enter = s.enter ? " enter" : "";
  s.enter = false;
  const top = `<div class="row session-top"><button class="btn sm ghost" data-go="blind" aria-label="Exit Blind Ear">✕</button><div class="progress" style="flex:1" role="progressbar" aria-label="Blind Ear progress" aria-valuemin="0" aria-valuemax="${s.queue.length}" aria-valuenow="${s.i}"><i style="width:${(s.i / s.queue.length) * 100}%"></i></div><span class="muted small">${s.i + 1}/${s.queue.length}</span></div>`;
  return `${top}
  <div class="card flash${enter}">
    <span class="tag new-tag">No choices · Blind Ear</span>
    ${s.revealed
      ? `<div class="romaji">${esc(it.romaji)}</div><div class="english">${esc(it.english)}</div>${wordsHTML(it)}${askHTML(it)}${playControlsHTML(it.id, { small: true })}`
      : `${playControlsHTML(it.id)}<div class="hint">${s.usedSlow ? "Now hit Play at normal speed — does it click?" : "Say or think what it means out loud before checking. Tap 0.7× Slow if it's a blur."}</div>`}
  </div>
  <div class="actions">
    ${s.revealed
      ? `<div class="grades" style="grid-template-columns:repeat(3,1fr)">
           <button class="btn again" data-blind-rate="blurred">Blurred</button>
           <button class="btn" data-blind-rate="slowOk">Needed slow</button>
           <button class="btn primary" data-blind-rate="fast">Got it fast</button>
         </div>`
      : `<button class="btn primary block big" data-blind-reveal>Check meaning</button>`}
  </div>`;
}

// ------------------------------------------------------------------ KONBINI & COUNTER REFLEX (off-script under pressure)
let reflexTimer = null;
function startReflex(setId = "all") {
  const queue = buildReflexQueue(setId);
  const s = { setId, queue, i: 0, phase: "listen", revealed: false, peekBail: false, dur: 4200, handled: 0, bailed: 0, froze: 0, retried: new Set(), enter: true, shownAt: Date.now() };
  go("reflex", { session: s });
  runReflex();
}
async function runReflex() {
  clearTimeout(reflexTimer);
  const s = session;
  if (!s || tab !== "reflex" || s.i >= s.queue.length) return;
  const sc = s.queue[s.i];
  s.phase = "listen"; s.revealed = false; s.peekBail = false; s.enter = true; s.shownAt = Date.now();
  render();
  await speak(sc);
  if (session !== s || tab !== "reflex" || s.revealed) return;
  s.phase = "respond"; render();
  reflexTimer = setTimeout(() => {
    if (session === s && tab === "reflex" && !s.revealed) { s.phase = "ready"; render(); }
  }, s.dur);
}
function viewReflex() {
  if (!session?.queue) {
    return `
    <button class="btn sm ghost" data-go="learn">← Practice</button>
    <h2>Konbini &amp; Counter Reflex</h2>
    <p class="sub">Real fast clerk keigo with zero multiple choice. Hear the line, fire back a reply out loud before time runs out, or use your bailout line smoothly.</p>
    <div class="stack">
      ${REFLEX_SETS.map((set, idx) => {
        const n = REFLEX_SCENARIOS.filter(set.filter).length;
        return `<button class="btn ${idx === 0 ? "primary big" : ""} block" data-reflex="${esc(set.id)}">${esc(set.label)} (${n})</button>`;
      }).join("")}
      <button class="btn block ghost" data-go="life">Open "Stuck? Bailout" pocket sheet</button>
    </div>`;
  }
  const s = session;
  if (s.i >= s.queue.length) {
    return `<div class="card empty"><b>Reflex drill done ⚡</b>${s.handled} handled · ${s.bailed} used bailout · ${s.froze} froze (retried once).
      <div class="stack" style="margin-top:16px"><button class="btn primary block" data-reflex="${esc(s.setId)}">Run it again</button><button class="btn block" data-go="reflex">Pick another set</button></div></div>`;
  }
  const sc = s.queue[s.i];
  const enter = s.enter ? " enter" : "";
  s.enter = false;
  const top = `<div class="row session-top"><button class="btn sm ghost" data-go="reflex" aria-label="Exit Konbini Reflex">✕</button><div class="progress" style="flex:1" role="progressbar" aria-label="Reflex progress" aria-valuemin="0" aria-valuemax="${s.queue.length}" aria-valuenow="${s.i}"><i style="width:${(s.i / s.queue.length) * 100}%"></i></div><span class="muted small">${s.i + 1}/${s.queue.length}</span></div>`;
  const playRow = `<div class="play-row"><button class="play${s.revealed ? " sm" : ""}" data-play-reflex aria-label="Replay clerk normal speed">${PLAY}</button><button class="btn sm slow-btn" data-play-reflex-slow aria-label="Replay clerk at 0.7x slow">0.7× Slow</button></div>`;
  return `${top}
  <div class="card flash${enter}">
    <span class="tag new-tag">${esc(sc.sceneLabel)} · Real-time</span>
    ${s.revealed
      ? `<div class="romaji pt-long">${esc(sc.romaji)}</div>
         <div class="english">${esc(sc.english)}</div>
         ${wordsHTML(sc)}
         <div class="rx-cue">${esc(sc.cue)}</div>
         <div class="rx-replies">
           <div class="small muted" style="font-weight:700;text-transform:uppercase;letter-spacing:.05em">Say back</div>
           ${sc.replies.map((r) => `<div class="rx-reply"><span class="muted small">${esc(r.label)}</span><b>${esc(r.romaji)}</b></div>`).join("")}
         </div>
         ${playRow}`
      : `${playRow}
         <div class="status" style="color:${s.phase === "respond" ? "var(--good)" : "var(--muted)"}">${s.phase === "listen" ? "Clerk is talking…" : s.phase === "respond" ? "Answer out loud now!" : "Check how you did"}</div>
         <div class="turn ${s.phase === "respond" ? "run" : ""}" style="--dur:${s.dur}ms"><i style="${s.phase === "ready" ? "transform:scaleX(1)" : ""}"></i></div>
         ${s.peekBail
           ? `<div class="rx-bail-peek"><b>Daijōbu desu</b> (I'm good) · <b>Sumimasen, mō ikkai onegaishimasu</b> (One more time)</div>`
           : `<button class="btn sm ghost" style="margin:4px auto 0" data-reflex-bail>Blanked out? Peek bailout</button>`}`}
  </div>
  <div class="actions">
    ${s.revealed
      ? `<div class="grades" style="grid-template-columns:repeat(3,1fr)">
           <button class="btn again" data-reflex-rate="froze">Froze</button>
           <button class="btn" data-reflex-rate="bailed">Bailout</button>
           <button class="btn primary" data-reflex-rate="handled">Handled it</button>
         </div>`
      : `<button class="btn primary block big" data-reflex-reveal>Check what they said</button>`}
  </div>`;
}

// ------------------------------------------------------------------ PHRASE WALL
function updateWallLink() {
  const hash = tab === "wall" ? wallLink(session.scene) : tab === "learn" ? "#practice" : "";
  if (location.hash === hash) return;
  // Some embedded browsers prohibit address changes. Practice still works.
  try { history.replaceState(history.state, "", location.href.split("#")[0] + hash); } catch {}
}

function wallChange(el) {
  const s = session;
  if (el.id === "wall-scene") {
    stopAudio();
    s.scene = s.scenes[el.selectedIndex];
    updateWallLink();
  } else if (el.id === "wall-recall") s.recall = el.checked;
  else if ("wallPair" in el.dataset) s.scene.pairs[el.dataset.wallPair].included = el.checked;
  else return;
  render();
  document.getElementById(el.id)?.focus({ preventScroll: true });
  announce($view.querySelector(".wall-count").textContent);
}

// A button can be inside the viewport but behind the fixed tabs. Scroll
// the words with their control, respecting the wall's safe-area padding.
$view.addEventListener("focusin", ({ target }) => {
  if (!target.matches(".wall :focus-visible")) return;
  const row = target.closest(".wall-line, .wall-check") || target;
  row.scrollIntoView({ block: "nearest", inline: "nearest" });
});

async function playWall(phrase, rate) {
  const old = $view.querySelector("[data-wall-audio]:not(:empty)");
  if (old) old.textContent = "";
  const playing = speak(phrase, { rate });
  const request = playbackId;
  if (await playing || request !== playbackId) return;
  const status = $view.querySelector(`[data-wall-audio="${phrase.id}"]`);
  if (status) {
    status.textContent = "Audio unavailable. Check your connection and replay.";
    announce(status.textContent);
  }
}

function wallAct(d) {
  const s = session;
  if ("wallPlay" in d) return playWall(s.scene.pairs[d.wallPlay][d.side]);
  if ("wallPrint" in d) {
    stopAudio();
    return window.print();
  }
  const turn = s.queue?.[s.i];
  if ("wallReplay" in d) return playWall(turn.cue);
  if ("wallSlow" in d) return playWall(turn.cue, SLOW_RATE);
  if ("wallAnswer" in d) return playWall(turn.reply);
  if (d.wallStep) {
    const line = wallStep(s, d.wallStep);
    go("wall", { session: s });
    if (line) playWall(line);
    if (s.revealed) $view.querySelector('[data-wall-step="next"]').scrollIntoView({ block: "nearest" });
    if (!s.queue) $view.querySelector('[data-wall-step="start"]').focus({ preventScroll: true });
  }
}

// ------------------------------------------------------------------ REAL LIFE (bailout sheet + log + word catcher)
function viewLife() {
  const learnedSpeak = [...items.values()].filter((it) => it.list === "speak" && state.cards[it.id]);
  const usedToday = new Set(state.used.filter((u) => u.day === today()).map((u) => u.id));
  const recent = [...state.used].reverse().slice(0, 8);
  return `
  <h2>Real life</h2>
  <p class="sub">Practise a conversation, get unstuck or log a phrase you used.</p>

  <button class="btn wall-link" data-go="wall">
    <svg viewBox="0 0 32 34" aria-hidden="true"><path d="M5 2h16l6 6v24H5zM21 2v7h6M10 14h12M10 20h12M10 26h7"/></svg>
    <span><b>Phrase wall</b><span>Listen, reply and print a sheet</span></span>
    <span aria-hidden="true">→</span>
  </button>

  <section class="card stack bailout-card">
    <div class="row">
      <span class="t"><b>Stuck? Say one of these</b><span class="muted small">Tap Play to lock these 7 lines into muscle memory before walking into a shop.</span></span>
    </div>
    <ul class="list bailout-list">
      ${BAILOUT_PHRASES.map((p) => `
        <li>
          <button class="play sm" data-play-bail="${esc(p.id)}" aria-label="Play ${esc(p.romaji)}">${PLAY}</button>
          <span class="t"><b>${esc(p.romaji)}</b><span>${esc(p.english)}</span><span class="words">${esc(p.when)}</span></span>
        </li>`).join("")}
    </ul>
    <button class="btn primary block" data-go="reflex">Drill Konbini &amp; Counter Reflex →</button>
  </section>

  ${RESTAURANT_STEPS.every(step => items.has(step.id)) ? `
  <details class="card restaurant">
    <summary>At a restaurant · 4 lines</summary>
    <p class="muted small">Ask, listen, then choose your next line. Tap to hear each one.</p>
    <ol class="list bailout-list">
      ${RESTAURANT_STEPS.map(({ id, cue }, index) => {
        const phrase = items.get(id);
        return `<li>
          <button class="play sm" data-play="${esc(id)}" aria-label="Play ${esc(phrase.romaji)}">${PLAY}</button>
          <span class="t"><span class="words">${index + 1} · ${esc(cue)}</span>
            <b>${esc(phrase.romaji)}</b><span>${esc(phrase.english)}</span></span>
        </li>`;
      }).join("")}
    </ol>
  </details>` : ""}

  <h3>Word catcher</h3>
  <form class="card stack" data-catch>
    <div><label for="c-r">What you heard (romaji, best guess)</label><input id="c-r" type="text" name="romaji" required autocomplete="off" autocapitalize="none" placeholder="e.g. shōganai"></div>
    <div><label for="c-e">Meaning (if you know it)</label><input id="c-e" type="text" name="english" autocomplete="off" placeholder="e.g. it can't be helped"></div>
    <div><label for="c-n">Where / note</label><input id="c-n" type="text" name="note" autocomplete="off" placeholder="e.g. coworker said it 3x at lunch"></div>
    <button class="btn primary block" type="submit">Catch it</button>
  </form>
  ${state.catches.length ? `<ul class="list" style="margin-top:12px">${[...state.catches].reverse().map((c) => `
    <li><span class="t"><b>${esc(c.romaji)}</b><span>${esc(c.english || "meaning?")}${c.note ? ` · ${esc(c.note)}` : ""}</span></span>
      ${c.inReview ? `<span class="tag good">in review</span>` : `<button class="btn sm" data-catch-review="${esc(c.id)}">Review it</button>`}
      <button class="btn sm ghost" data-catch-del="${esc(c.id)}" aria-label="Delete ${esc(c.romaji)}">✕</button></li>`).join("")}</ul>` : ""}

  <h3>Used it today</h3>
  ${learnedSpeak.length ? `<ul class="list">${learnedSpeak.map((it) => `
    <li><span class="t"><b>${esc(it.romaji)}</b><span>${esc(it.english)}</span></span>
      ${usedToday.has(it.id) ? `<span class="tag good">used ✓</span>` : `<button class="btn sm" data-used="${it.id}">Used it</button>`}</li>`).join("")}</ul>`
    : `<div class="card empty"><b>No phrases yet</b>Learn a speak batch, then come back after you try one out.</div>`}

  ${recent.length ? `<h3>Recent</h3><ul class="list">${recent.map((u) => { const it = itemOf(u.id); return it ? `<li><span class="t"><b>${esc(it.romaji)}</b><span>${esc(u.day)}${u.note ? ` · ${esc(u.note)}` : ""}</span></span></li>` : ""; }).join("")}</ul>` : ""}`;
}

// ------------------------------------------------------------------ events
// Each act checks the step on screen, so a stray or doubled tap never answers the next one.
function dailyAct(d) {
  const s = session, step = tab === "daily" && s?.steps?.[s.i];
  if (!step) return;
  if (!itemOf(step.id)) return nextStep(s);
  // The next screen's button can sit where the last one was: a doubled tap must not answer it unseen.
  if (Date.now() - s.shownAt < 400) return;
  if (d.dailyNew && step.kind === "new") {
    const known = d.dailyNew === "5";
    if (!state.cards[step.id]) { state.cards[step.id] = known ? schedule(newCard(), 5) : newCard(); bump("learned"); s.fresh++; save(); }
    // Known already: no need to ask for it again today.
    if (known) s.steps = s.steps.filter((x, n) => n <= s.i || x.id !== step.id);
    return nextStep(s);
  }
  if (d.dailyPick && step.kind === "hear" && s.picked === null && s.choices.includes(d.dailyPick)) {
    const right = d.dailyPick === step.id;
    s.picked = d.dailyPick;
    answerStep(s, right); render();
    announce(right ? "Right." : `Not quite. It means ${itemOf(step.id).english}.`);
    if (right) dailyTimer = setTimeout(() => { if (session === s && s.steps[s.i] === step) nextStep(s); }, 1600);
    else speak(itemOf(step.id));
    return;
  }
  if ("dailyNext" in d && step.kind === "hear" && s.picked !== null) return nextStep(s);
  if ("dailyReveal" in d && step.kind === "say" && !s.revealed) { s.revealed = true; s.shownAt = Date.now(); render(); announce(itemOf(step.id).romaji); speak(itemOf(step.id)); return; }
  if (d.dailySaid && step.kind === "say" && s.revealed) { answerStep(s, d.dailySaid === "1"); return nextStep(s); }
}

document.querySelector(".tabs").addEventListener("click", (e) => {
  const b = e.target.closest("button[data-tab]");
  if (b) go(b.dataset.tab);
});

document.getElementById("open-settings").addEventListener("click", () => go("settings"));

$view.addEventListener("click", (e) => {
  const t = e.target.closest("button, [data-go]");
  if (!t) return;
  const d = t.dataset;

  if ("walk" in d) {
    stopAudio();
    return openWalk(batches, esc, context => openNotebook({ context, items: [...items.values()], esc, uid }));
  }
  if ("book" in d) {
    clearTimeout(dailyTimer); // Keep an answered listening card until Next.
    return openNotebook({ context: itemOf(d.book), items: [...items.values()], esc, uid });
  }
  if ("clearWords" in d) {
    const search = $view.querySelector("[data-word-search]");
    search.value = "";
    filterWords("");
    search.focus();
    return;
  }
  if (d.account) return handleAccountAct(d.account);
  if (d.go === "wall") return go("wall", { session: createWall(items) });
  if (d.go) return go(d.go);
  if (tab === "wall") return wallAct(d);
  if (d.play) return speak(itemOf(d.play));
  if (d.playSlow) {
    if (tab === "blind" && session?.queue) { session.usedSlow = true; render(); }
    return speak(itemOf(d.playSlow), { rate: SLOW_RATE });
  }
  if (d.playBail) {
    const p = BAILOUT_PHRASES.find((x) => x.id === d.playBail);
    if (p) return speak(p);
    return;
  }
  if ("playTest" in d || "playTestSlow" in d || "testExit" in d || "testHint" in d || d.testPick || "testSkip" in d || "testNext" in d || "testReveal" in d || d.testRate || "testBuild" in d || "testBuildSkip" in d || d.testComfort || "testFinish" in d) return testAct(d);
  if ("testStart" in d) return startLevelTest();
  if (d.testCopy) return copyPlacementResult(d.testCopy);
  if (d.testView) return go("test", { session: { stage: "home", selectedId: d.testView } });
  if (d.learn) return startLearn(d.learn);

  if (d.blind) return startBlind(d.blind);
  if ("blindReveal" in d && tab === "blind" && session?.queue && !session.revealed) {
    session.revealed = true; session.shownAt = Date.now(); render();
    const it = itemOf(session.queue[session.i]);
    if (it) announce(`${it.romaji}: ${it.english}`);
    return;
  }
  if (d.blindRate && tab === "blind" && session?.queue && session.revealed) {
    if (!["blurred", "slowOk", "fast"].includes(d.blindRate)) return;
    const id = session.queue[session.i];
    if (!session.retried.has(id)) session[d.blindRate]++;
    if (d.blindRate === "blurred" && !session.retried.has(id)) { session.retried.add(id); session.queue.push(id); }
    bump("practiced"); save();
    session.i++; session.revealed = false; session.usedSlow = false; session.enter = true; session.shownAt = Date.now();
    render();
    if (session.i < session.queue.length) speak(itemOf(session.queue[session.i]));
    return;
  }

  if (d.reflex) return startReflex(d.reflex);
  if ("playReflex" in d && tab === "reflex" && session?.queue?.[session.i]) return speak(session.queue[session.i]);
  if ("playReflexSlow" in d && tab === "reflex" && session?.queue?.[session.i]) return speak(session.queue[session.i], { rate: SLOW_RATE });
  if ("reflexBail" in d && tab === "reflex" && session?.queue && !session.revealed) { session.peekBail = true; render(); return; }
  if ("reflexReveal" in d && tab === "reflex" && session?.queue && !session.revealed) {
    clearTimeout(reflexTimer);
    session.revealed = true; session.phase = "ready"; session.shownAt = Date.now(); render();
    const sc = session.queue[session.i];
    if (sc) announce(`${sc.romaji}: ${sc.english}`);
    return;
  }
  if (d.reflexRate && tab === "reflex" && session?.queue && session.revealed) {
    if (!["froze", "bailed", "handled"].includes(d.reflexRate)) return;
    const sc = session.queue[session.i];
    if (!session.retried.has(sc.id)) session[d.reflexRate]++;
    if (d.reflexRate === "froze" && !session.retried.has(sc.id)) { session.retried.add(sc.id); session.queue.push(sc); }
    bump("practiced"); save();
    session.i++;
    if (session.i >= session.queue.length) return render();
    return runReflex();
  }

  if ("daily" in d) return startDaily();
  if (d.dailyNew || d.dailyPick || "dailyNext" in d || "dailyReveal" in d || d.dailySaid) return dailyAct(d);
  if (d.mission) {
    if (state.used.some((u) => u.id === d.mission && u.day === today())) return;
    state.used.push({ id: d.mission, day: today(), note: "", key: uid(), at: Date.now() });
    bump("used"); const saved = save(); render(); if (saved) toast("Logged. Nice work using it for real.");
    return;
  }
  if (d.anchor) { state.settings.anchor = d.anchor; const saved = save(); render(); if (saved) toast(`Set: ${d.anchor.toLowerCase()}.`); return; }

  if ("learnAdd" in d || "learnSkip" in d || "learnNext" in d) {
    const id = session.queue[session.i];
    if ("learnAdd" in d && !state.cards[id]) { state.cards[id] = newCard(); bump("learned"); save(); }
    session.i++; render();
    if (session.i < session.queue.length) speak(itemOf(session.queue[session.i]));
    return;
  }

  if ("reveal" in d) {
    session.revealed = true; render();
    const it = itemOf(session.queue[session.i]);
    if (session.dir === "speak" || !it.ja) speak(it); // hear the answer after saying it
    return;
  }
  if (d.grade) {
    const id = session.queue[session.i];
    const g = Number(d.grade);
    state.cards[id] = schedule(state.cards[id], g);
    bump("reviews"); save();
    if (g < 3) session.queue.push(id); // see it again before the session ends
    else session.done++;
    session.i++; session.revealed = false; session.dir = null;
    render();
    const nextId = session.queue[session.i];
    const ni = nextId && itemOf(nextId);
    if (ni && state.settings.direction === "listen") speak(ni);
    return;
  }
  if ("reviewAgain" in d) return go("review");

  if (d.practice) return startPractice(d.practice);
  if (d.pick) {
    const s = session;
    // Ignore a pick that is not for the question on screen: already answered, past the end,
    // or a stale click on a previous question's button.
    if (tab !== "practice" || !s?.queue || s.picked !== null || s.i >= s.queue.length || !s.choices.includes(d.pick)) return;
    const id = s.queue[s.i];
    s.picked = d.pick;
    if (d.pick === id) { if (!s.retried.has(id)) s.right++; }
    else if (!s.retried.has(id)) { s.missed++; s.retried.add(id); s.queue.push(id); }
    bump("practiced"); save(); render();
    announce(d.pick === id ? "Right." : "Not quite.");
    if (d.pick !== id) speak(itemOf(id));
    return;
  }
  if ("practiceNext" in d) {
    const s = session;
    // Next only advances an answered question; a stray or doubled click must not skip one.
    if (tab !== "practice" || !s?.queue || s.picked === null) return;
    s.i++; s.picked = null;
    if (s.i < s.queue.length) { s.choices = practiceChoices(s.queue[s.i]); render(); playPractice(s); }
    else render();
    return;
  }

  if (d.shadow) return startShadow(d.shadow);
  if ("shadowRestart" in d) return startShadow(session.source);
  if ("shadowReplay" in d) { session.phase = "listen"; return runShadow(); }
  if ("shadowSkip" in d) {
    clearTimeout(speakTimer);
    if ("speechSynthesis" in window) speechSynthesis.cancel();
    session.i++;
    if (session.i >= session.queue.length) return render();
    return runShadow();
  }
  if (d.shadowRate) {
    session[d.shadowRate]++;
    bump("spoken"); save();
    if (d.shadowRate === "again") session.queue.push(session.queue[session.i]);
    session.i++;
    if (session.i >= session.queue.length) return render();
    return runShadow();
  }

  if (d.used) {
    const note = prompt("Any note? (optional, e.g. who / where)");
    if (note === null) return;
    state.used.push({ id: d.used, day: today(), note: note.trim(), key: uid(), at: Date.now() });
    bump("used"); const saved = save(); render(); if (saved) toast("Logged. Nice work using it for real.");
    return;
  }
  if (d.catchReview) {
    const c = state.catches.find((x) => String(x.id) === d.catchReview);
    if (c) { c.inReview = true; c.at = Date.now(); state.cards[`c-${c.id}`] = newCard(); const saved = save(); render(); if (saved) toast("Added to review."); }
    return;
  }
  if (d.catchDel) {
    if (!confirm("Delete this word?")) return;
    state.catches = state.catches.filter((x) => String(x.id) !== d.catchDel);
    indexCatches();
    tombstone("catches", d.catchDel);
    if (state.cards[`c-${d.catchDel}`]) { delete state.cards[`c-${d.catchDel}`]; tombstone("cards", `c-${d.catchDel}`); }
    save(); render(); return;
  }

  if (d.setDir) { state.settings.direction = d.setDir; state.settingsAt = Date.now(); save(); render(); return; }
  if ("testVoice" in d) { speak({ id: "b23-01", audio: "audio/b23-01.mp3", ja: "おつかれさまです。" }).then((ok) => { if (!ok) toast("No Japanese voice played. See the tip above."); }); return; }
  if ("export" in d) return exportBackup();
  if ("clearPractice" in d) {
    if (!confirm("Clear One more turn marks and settings, plus Listening room choices and notes for every pack in this browser? Your course and notebook will stay.")) return;
    try { clearPractice(); toast("Scene marks and listening data cleared."); }
    catch { toast("Couldn’t clear all practice data. Check browser storage and try again."); }
    return;
  }
  if ("reset" in d) {
    if (!confirm(`Erase course progress on this device? Export a backup first to keep it. Your notebook, One more turn and Listening room data will stay.${resetNote()}`)) return;
    try { resetLocalProgress(); go("home"); toast("Reset."); }
    catch (err) { toast(err.message); }
    return;
  }
});

$view.addEventListener("input", (e) => {
  if ("wordSearch" in e.target.dataset) filterWords(e.target.value);
  if ("testGoal" in e.target.dataset && session?.stage === "run") session.goalNote = e.target.value;
});

$view.addEventListener("change", (e) => {
  const el = e.target;
  if (tab === "wall") return wallChange(el);
  if (el.dataset.set) {
    const k = el.dataset.set;
    state.settings[k] = k === "voice" ? el.value : Number(el.value) || blank().settings[k];
    if (k === "newPerDay") state.settings.newPerDay = Math.min(100, Math.max(1, Math.round(state.settings.newPerDay)));
    if (k === "voice") pickVoice();
    else state.settingsAt = Date.now();
    save(); updateChrome();
  }
  if ("import" in el.dataset && el.files[0]) importBackup(el.files[0]).finally(() => { el.value = ""; });
});

$view.addEventListener("submit", (e) => {
  const af = e.target.closest("form[data-account-form]");
  if (af) { e.preventDefault(); handleAccountSubmit(af); return; }
  const f = e.target.closest("form[data-catch]");
  if (!f) return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(f));
  const romaji = String(data.romaji || "").trim();
  if (!romaji) return;
  state.catches.push({ id: Date.now(), romaji, english: String(data.english || "").trim(), note: String(data.note || "").trim(), day: today(), inReview: false, at: Date.now() });
  indexCatches();
  const saved = save(); render(); if (saved) toast("Caught. Add it to review once you know the meaning.");
});

// ------------------------------------------------------------------ backup
function exportBackup() {
  const blob = new Blob([JSON.stringify({ app: "nihongo-ears", exported: new Date().toISOString(), state }, null, 2)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `nihongo-backup-${today()}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
async function importBackup(file) {
  const before = storedProgress;
  let next;
  try {
    const data = JSON.parse(await file.text());
    next = normalize(validateBackup(data));
  } catch { toast("Can't read this backup. Your progress hasn't changed."); return; }
  if (accountStale() || before !== storedProgress || !progressCurrent()) {
    toast("Progress changed. Reload and check it before restoring a backup.");
    return;
  }
  if (!confirm("Replace the course progress on this device with this backup?")) return;
  // Never expose a replacement to auto-sync if storage refused the restore.
  if (accountStale()) { toast("Reload and check your account before restoring a backup."); return; }
  try { storeProgress(next); }
  catch { toast("Couldn't restore. Check browser storage. Your progress hasn't changed."); return; }
  state = next;
  indexCatches();
  markDirty();
  go("home");
  toast("Backup restored.");
}

// ------------------------------------------------------------------ start
// Redraw only on Today and on Settings, where the Account panel is: elsewhere a redraw could cut into a session.
const redrawHome = () => { if (tab === "home" || tab === "settings") render(); else updateChrome(); };
setAccountHooks({
  progressCurrent,
  getState: () => state,
  setState: (next) => {
    if (accountStale()) return false;
    try { storeProgress(next); } catch { return false; }
    state = next; indexCatches(); redrawHome();
    return true;
  },
  clearState: () => {
    if (!progressCurrent()) throw new Error("Reload to see the latest progress before erasing it.");
    try { localStorage.removeItem(KEY); storedProgress = null; }
    catch { throw new Error("Could not erase local progress. Check browser storage and try again."); }
    state = blank(); indexCatches(); redrawHome();
  },
  deviceId,
  blank,
  render: redrawHome,
});

(async function start() {
  // The email sign-in link lands here with tokens in the hash: take them out of the address bar first.
  const signInHash = isSignInHash(location.hash) ? location.hash : "";
  if (signInHash) history.replaceState(null, "", location.pathname + location.search);
  try { await loadContent(); }
  catch { $view.innerHTML = `<div class="card empty"><b>Couldn't load the phrases</b>Check your connection and reload.</div>`; return; }
  const visitWall = () => go("wall", { session: createWall(items, location.hash) });
  if (!signInHash && isWallLink(location.hash)) visitWall();
  else if (!signInHash && location.hash === "#practice") go("learn");
  else go(signInHash ? "settings" : "home"); // the sign-in result shows in the Account panel
  window.addEventListener("hashchange", () => {
    if (isWallLink(location.hash)) visitWall();
    else if (location.hash === "#practice") go("learn");
    else if (!location.hash && tab === "wall") go("life");
  });
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  if (signInHash) await acceptSignInLink(signInHash);
  accountAutoSync();
  document.addEventListener("visibilitychange", () => accountAutoSync({ leaving: document.visibilityState === "hidden" }));
})();
