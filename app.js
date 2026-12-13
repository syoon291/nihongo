// Nihongo Ears: a personal Japanese speaking & listening trainer.
// Progress lives in this browser (localStorage). Signing in to an account
// (account-view.js) also keeps a copy there, synced record by record.
import { setAccountHooks, accountsOn, accountHTML, handleAccountAct, handleAccountSubmit, markDirty, resetNote, accountAutoSync, isSignInHash, acceptSignInLink } from "./account-view.js";
import { blank, normalize, validateBackup } from "./backup.js";
import { dayKey, addDays, shuffle, schedule as scheduleOn, newCard as newCardOn, streakInfo, buildSession, choicesFor, milestones, missionFor, GOAL } from "./daily.js";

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
function deviceId() {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) { id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36); try { localStorage.setItem(DEVICE_KEY, id); } catch {} }
  return id;
}
const uid = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return blank();
    const parsed = JSON.parse(raw), s = normalize(parsed);
    // Keep the keys given to uses logged before accounts (a failed write is fine: they are the same next time).
    if (Array.isArray(parsed.used) && parsed.used.some((u) => u && !u.key)) try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {}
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
  try { localStorage.setItem(KEY, JSON.stringify(state)); markDirty(); }
  catch { toast("Couldn't save. Is private browsing on?"); }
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
function pickVoice() {
  const voices = speechSynthesis.getVoices().filter((v) => v.lang && v.lang.toLowerCase().startsWith("ja"));
  jaVoice = voices.find((v) => v.name === state.settings.voice) || voices.find((v) => /premium|enhanced|kyoko|o-ren|google/i.test(v.name)) || voices[0] || null;
  return voices;
}
if ("speechSynthesis" in window) {
  pickVoice();
  speechSynthesis.onvoiceschanged = () => { pickVoice(); };
}
function speak(item, { rate } = {}) {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window) || !item?.ja) { resolve(false); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(item.ja);
    u.lang = "ja-JP";
    if (jaVoice) u.voice = jaVoice;
    u.rate = rate ?? state.settings.rate;
    // iOS Safari sometimes never fires onend: give up waiting after a generous estimate.
    let settled = false;
    const done = (ok) => { if (!settled) { settled = true; clearTimeout(guard); resolve(ok); } };
    const guard = setTimeout(() => done(true), 2500 + item.ja.length * 450 / u.rate);
    u.onend = () => done(true);
    u.onerror = () => done(false);
    speechSynthesis.speak(u);
  });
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
  setTimeout(() => t.remove(), 2200);
  announce(msg);
}
// The common words inside a phrase, under its meaning.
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
}

// ------------------------------------------------------------------ router
let tab = "home";
let session = null; // per-tab transient state
// Screens opened from another tab keep that tab lit.
const TAB_OF = { daily: "home", review: "learn", speak: "learn", practice: "learn", words: "learn" };
function go(next, opts = {}) {
  if ("speechSynthesis" in window) speechSynthesis.cancel();
  clearTimeout(speakTimer);
  clearTimeout(dailyTimer);
  tab = next; session = opts.session ?? null;
  for (const b of document.querySelectorAll(".tabs button")) b.setAttribute("aria-current", b.dataset.tab === (TAB_OF[tab] || tab) ? "page" : "false");
  render();
  window.scrollTo(0, 0);
}
let renderedTab = null;
function render() {
  updateChrome();
  const views = { home: viewHome, daily: viewDaily, learn: viewLearn, review: viewReview, speak: viewSpeak, life: viewLife, practice: viewPractice, words: viewWords };
  // A redraw of the same screen (a sync, a logged use) keeps the panels the person opened.
  const panel = (d) => d.id || d.className;
  const open = renderedTab === tab ? new Set([...$view.querySelectorAll("details[open]")].map(panel)) : new Set();
  $view.innerHTML = views[tab]();
  renderedTab = tab;
  for (const d of $view.querySelectorAll("details")) if (open.has(panel(d))) d.open = true;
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
  return `
  <h2>${greeting()}</h2>
  <p class="sub">${sub}</p>
  <div class="stack">
    <section class="card today-card" aria-label="Today">
      <div class="row"><b>Today</b><span class="spacer"></span><span class="muted small">${full ? "done" : `${done} of ${GOAL}`}</span></div>
      <div class="progress" aria-hidden="true"><i style="width:${Math.min(100, (done / GOAL) * 100)}%"></i></div>
      <button class="btn ${full ? "" : "primary"} block big" data-daily>${full ? "One more round" : done ? "Keep going" : "Start"}</button>
      ${state.settings.anchor ? `<p class="small muted center" style="margin:0">${esc(state.settings.anchor)}</p>` : ""}
    </section>
    ${missionHTML()}
    ${weekHTML(st, days)}
    ${nextMilestoneHTML()}
    ${settingsHTML()}
    ${accountHTML()}
  </div>`;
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
  return h < 11 ? "Ohayō!" : h < 18 ? "Konnichiwa!" : "Konbanwa!";
}
function settingsHTML() {
  const s = state.settings;
  const voices = "speechSynthesis" in window ? pickVoice() : [];
  return `
  <details class="card settings">
    <summary>Settings & backup</summary>
    <div class="stack" style="margin-top:14px">
      <div>
        <label>Full review direction</label>
        <div class="seg" role="group" aria-label="Review direction">
          ${[["listen", "Hear → meaning"], ["speak", "Meaning → say it"], ["mix", "Mix"]].map(([v, t]) => `<button data-set-dir="${v}" aria-pressed="${s.direction === v}">${t}</button>`).join("")}
        </div>
      </div>
      <div class="row">
        <div style="flex:1"><label for="npd">New cards per day</label><input id="npd" type="number" min="1" max="100" value="${s.newPerDay}" data-set="newPerDay"></div>
        <div style="flex:1"><label for="rate">Voice speed</label>
          <select id="rate" data-set="rate">${[[0.7, "Slow"], [0.9, "Natural"], [1, "Fast"]].map(([v, t]) => `<option value="${v}" ${Number(s.rate) === v ? "selected" : ""}>${t}</option>`).join("")}</select></div>
      </div>
      <div>
        <label for="voice">Japanese voice</label>
        ${voices.length
          ? `<select id="voice" data-set="voice"><option value="">Automatic</option>${voices.map((v) => `<option ${v.name === s.voice ? "selected" : ""}>${esc(v.name)}</option>`).join("")}</select>`
          : `<p class="small muted" style="margin:0">No Japanese voice found in this browser. On iPhone: Settings → Accessibility → Spoken Content → Voices → Japanese.</p>`}
        <button class="btn sm" style="margin-top:8px" data-test-voice>Test voice</button>
      </div>
      <div>
        <label>When I practise</label>
        ${anchorPicker()}
        <p class="small muted" style="margin:8px 0 0">Want a nudge on iPhone? Shortcuts app → Automation → Time of Day → Show Notification.</p>
      </div>
      <div class="row wrap-row">
        <button class="btn sm" data-export>Export backup</button>
        <label class="btn sm" style="margin:0">Import backup<input type="file" accept="application/json" data-import hidden></label>
        <span class="spacer"></span>
        <button class="btn sm ghost" data-reset style="color:var(--accent)">Reset all</button>
      </div>
      <p class="small muted" style="margin:0">Progress is saved on this device${accountsOn() ? ", and in your account when you sign in (below)" : ""}. Export now and then to keep a copy.</p>
    </div>
  </details>`;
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
  s.picked = null; s.revealed = false; s.shownAt = Date.now();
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
  const play = it.ja ? `<button class="play" data-play="${it.id}" aria-label="Play audio">${PLAY}</button>` : "";
  const top = `<div class="row session-top"><button class="btn sm ghost" data-go="home" aria-label="Stop for now">✕</button><div class="progress" style="flex:1" role="progressbar" aria-label="Session progress" aria-valuemin="0" aria-valuemax="${s.steps.length}" aria-valuenow="${s.i}"><i style="width:${(s.i / s.steps.length) * 100}%"></i></div></div>`;
  const both = `<div class="romaji">${esc(it.romaji)}</div><div class="english">${esc(it.english)}</div>${wordsHTML(it)}`;
  if (step.kind === "new") return `${top}
  <div class="card flash"><span class="tag good new-tag">new</span>${play}${both}<div class="hint">Listen, then say it out loud twice.</div></div>
  <div class="stack actions"><button class="btn primary block big" data-daily-new="4">I said it</button><button class="btn block ghost" data-daily-new="5">I already know this one</button></div>`;
  if (step.kind === "hear") {
    s.choices ||= choicesFor(it, allItems()); // the first screen is drawn before openStep picks them
    const answered = s.picked !== null, right = s.picked === step.id;
    return `${top}
  <div class="card flash">${play}${answered || s.noAudio ? `<div class="romaji">${esc(it.romaji)}</div>` : ""}${answered ? wordsHTML(it) : ""}
    <div class="hint">${answered ? (right ? "Right." : "Not quite. It comes back at the end.") : s.noAudio ? "No Japanese voice here, so read it. What does it mean?" : "What does it mean?"}</div></div>
  <div class="choices" role="group" aria-label="Meanings">${s.choices.filter((cid) => itemOf(cid)).map((cid) => `<button class="btn block ${!answered ? "" : cid === step.id ? "right" : cid === s.picked ? "wrong" : ""}" data-daily-pick="${cid}" ${answered ? "disabled" : ""}>${esc(itemOf(cid).english)}</button>`).join("")}</div>
  ${answered ? `<button class="btn primary block big" style="margin-top:12px" data-daily-next>Next</button>` : ""}`;
  }
  return `${top}
  <div class="card flash">${s.revealed ? `${both}${it.ja ? `<button class="play sm" style="margin:6px auto 0" data-play="${it.id}" aria-label="Play audio">${PLAY}</button>` : ""}` : `<div class="say-front">${esc(it.english)}</div><div class="hint">Say it in Japanese, out loud.</div>`}</div>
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
  const learnedListen = learnedListenIds().length;
  return `
  <h2>Practice</h2>
  <p class="sub">Extra practice, whenever you want it. The daily session on Today already mixes all of this.</p>
  <div class="stack">
    <button class="btn block" data-go="review">Review everything due (${dueIds().length})</button>
    <button class="btn block" data-go="speak">Shadow out loud</button>
    <button class="btn block" data-go="words">Word list</button>
  </div>
  <h3>Phrases</h3>
  <p class="sub small">${left ? `${left} new card${left === 1 ? "" : "s"} left in today's goal.` : "Today's new-card goal is done. Extra is fine, but reviews matter more."} Speak batches are phrases to say; listen batches are words to recognize.</p>
  <ul class="list">
    ${batches.map((b) => { const p = batchProgress(b); return `
      <li><button class="batch-btn" data-learn="${b.id}">
        <span class="t"><b>${esc(b.title)}</b><span>${p.n}/${p.total} learned</span></span>
        <span class="tag ${b.list === "speak" ? "good" : ""}">${b.list}</span>
      </button>${b.list === "listen" ? `<button class="btn sm" data-practice="${b.id}" aria-label="Practice ${esc(b.title)}">Practice</button>` : ""}</li>`; }).join("")}
  </ul>
  <h3>Listening practice</h3>
  <div class="card stack">
    <p class="small muted" style="margin:0">Hear a word, pick what it means. Just practice: your review schedule doesn't change.</p>
    <button class="btn primary block" data-practice="learned" ${learnedListen >= 2 ? "" : "disabled"}>Practice my learned words (${learnedListen})</button>
    ${learnedListen >= 2 ? "" : `<p class="small muted center" style="margin:0">Learn a listen batch first, or tap Practice on one above.</p>`}
  </div>`;
}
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
    <div class="english">${esc(it.english)}</div>${wordsHTML(it)}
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
    ? `<button class="play" data-play="${id}" aria-label="Play audio">${PLAY}</button><div class="hint">What does it mean?</div>`
    : `<div class="english" style="font-size:24px;color:var(--ink)">${esc(it.english)}</div><div class="hint">Say it in Japanese, out loud.</div>`;
  const back = `
    <div class="romaji">${esc(it.romaji)}</div>
    <div class="english">${esc(it.english)}</div>${wordsHTML(it)}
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
    <div class="status" style="color:${phase === "turn" ? "var(--good)" : "var(--muted)"}">${statusText}</div>
    <div class="turn ${phase === "turn" ? "run" : ""}" style="--dur:${session.dur}ms"><i style="${phase === "rate" ? "width:100%" : ""}"></i></div>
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
    <button class="play" data-play="${id}" aria-label="Play audio">${PLAY}</button>
    ${answered || s.noAudio ? `<div class="romaji">${esc(it.romaji)}</div>` : ""}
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
const plain = (s) => String(s).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function viewWords() {
  return `
  <button class="btn sm ghost" data-go="learn">← Practice</button>
  <h2>Word list</h2>
  <p class="sub">Every phrase in the app, with the common words inside it.</p>
  <label for="word-q" class="visually-hidden">Search</label>
  <input id="word-q" type="search" placeholder="Search romaji or English" autocomplete="off" autocapitalize="none" data-word-search>
  <p class="small muted" id="word-count" role="status">${items.size} phrases</p>
  ${batches.map((b) => `<section data-word-group><h3>${esc(b.title)}</h3><ul class="list">${b.items.map((it) => `
    <li data-find="${esc(plain(`${it.romaji} ${it.english} ${it.words || ""}`))}"><button class="play sm" data-play="${it.id}" aria-label="Play ${esc(it.romaji)}">${PLAY}</button>
      <span class="t"><b>${esc(it.romaji)}</b><span>${esc(it.english)}</span>${it.words ? `<span class="words">${esc(it.words)}</span>` : ""}</span>${state.cards[it.id] ? `<span class="tag good">learned</span>` : ""}</li>`).join("")}</ul></section>`).join("")}
  <section class="card" style="margin-top:22px"><b>The 1,000 most spoken words</b><p class="small muted" style="margin:4px 0 12px">The owner's full study list, in order of use. It opens on claude.ai and needs the owner's sign-in.</p>
    <a class="btn block" href="${WORDS_1000}" target="_blank" rel="noopener noreferrer">Open the 1,000 list</a></section>`;
}
function filterWords(q) {
  const want = plain(q.trim());
  let n = 0;
  for (const g of $view.querySelectorAll("[data-word-group]")) {
    let any = false;
    for (const li of g.querySelectorAll("li")) { const hit = li.dataset.find.includes(want); li.hidden = !hit; if (hit) { any = true; n++; } }
    g.hidden = !any;
  }
  document.getElementById("word-count").textContent = `${n} phrase${n === 1 ? "" : "s"}`;
}

// ------------------------------------------------------------------ REAL LIFE (log + word catcher)
function viewLife() {
  const learnedSpeak = [...items.values()].filter((it) => it.list === "speak" && state.cards[it.id]);
  const usedToday = new Set(state.used.filter((u) => u.day === today()).map((u) => u.id));
  const recent = [...state.used].reverse().slice(0, 8);
  return `
  <h2>Real life</h2>
  <p class="sub">Tap a phrase when you use it on a real person. Catch words you hear so they don't slip away.</p>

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

$view.addEventListener("click", (e) => {
  const t = e.target.closest("button, [data-go]");
  if (!t) return;
  const d = t.dataset;

  if (d.account) return handleAccountAct(d.account);
  if (d.go) return go(d.go);
  if (d.play) return speak(itemOf(d.play));
  if (d.learn) return startLearn(d.learn);

  if ("daily" in d) return startDaily();
  if (d.dailyNew || d.dailyPick || "dailyNext" in d || "dailyReveal" in d || d.dailySaid) return dailyAct(d);
  if (d.mission) {
    if (state.used.some((u) => u.id === d.mission && u.day === today())) return;
    state.used.push({ id: d.mission, day: today(), note: "", key: uid(), at: Date.now() });
    bump("used"); save(); render(); toast("Logged. Nice work using it for real.");
    return;
  }
  if (d.anchor) { state.settings.anchor = d.anchor; save(); render(); toast(`Set: ${d.anchor.toLowerCase()}.`); return; }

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
    bump("used"); save(); render(); toast("Logged. Nice work using it for real.");
    return;
  }
  if (d.catchReview) {
    const c = state.catches.find((x) => String(x.id) === d.catchReview);
    if (c) { c.inReview = true; c.at = Date.now(); state.cards[`c-${c.id}`] = newCard(); save(); render(); toast("Added to review."); }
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
  if ("testVoice" in d) { speak({ ja: "こんにちは。にほんご、がんばって！" }).then((ok) => { if (!ok) toast("No Japanese voice played. See the tip above."); }); return; }
  if ("export" in d) return exportBackup();
  if ("reset" in d) {
    if (!confirm(`Erase all progress on this device? Export a backup first if you want to keep it.${resetNote()}`)) return;
    state = blank(); indexCatches(); save(); go("home"); toast("Reset."); return;
  }
});

$view.addEventListener("input", (e) => { if ("wordSearch" in e.target.dataset) filterWords(e.target.value); });

$view.addEventListener("change", (e) => {
  const el = e.target;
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
  save(); render(); toast("Caught. Add it to review once you know the meaning.");
});

// ------------------------------------------------------------------ backup
function exportBackup() {
  const blob = new Blob([JSON.stringify({ app: "nihongo-ears", exported: new Date().toISOString(), state }, null, 2)], { type: "application/json" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `nihongo-backup-${today()}.json` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
async function importBackup(file) {
  try {
    const data = JSON.parse(await file.text());
    const s = validateBackup(data);
    if (!confirm("Replace the progress on this device with this backup?")) return;
    state = normalize(s);
    indexCatches();
    save(); go("home"); toast("Backup restored.");
  } catch { toast("That file isn't a Nihongo Ears backup."); }
}

// ------------------------------------------------------------------ start
// Redraw only on Home, where the Account panel is: elsewhere a redraw could cut into a session.
const redrawHome = () => { if (tab === "home") render(); else updateChrome(); };
setAccountHooks({
  getState: () => state,
  setState: (next) => { state = next; indexCatches(); save(); redrawHome(); },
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
  go("home");
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
  if (signInHash) await acceptSignInLink(signInHash);
  accountAutoSync();
  document.addEventListener("visibilitychange", () => accountAutoSync({ leaving: document.visibilityState === "hidden" }));
})();
