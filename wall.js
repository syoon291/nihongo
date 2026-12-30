// Short exchanges from the lesson library and the counter drills. Keep a cue
// and its reply together when trimming a sheet or practising by ear.
import { REFLEX_SCENARIOS, BAILOUT_PHRASES } from "./reflex.js";

const situations = [
  ["At the konbini", [
    ["Bring your own bag", "rx-01", "b4-01"],
    ["Heat the bento", "rx-02", "b4-02"],
    ["Take chopsticks", "rx-04", "rx-bail-2"],
    ["Skip the receipt", "rx-05", "b26-09"],
  ]],
  ["Ordering dinner", [
    ["A table for two", "rx-12", "b10-06"],
    ["Ask for a recommendation", "rx-13", "b25-03"],
    ["Point to a second choice", "rx-15", "b4-03"],
    ["Split the bill", "rx-14", "b25-13"],
  ]],
  ["Asking for help", [
    ["Check the price you heard", "b14-01", "rx-bail-3"],
    ["Slow the cashier down", "rx-08", "b24-03"],
    ["Ask for simpler words", "rx-15", "b24-12"],
    ["Catch a word with a friend", "b24-10", "b24-02"],
  ]],
  ["Making plans", [
    ["Accept an invitation", "b28-11", "b2-08"],
    ["Suggest a day", "b28-12", "b28-13"],
    ["Meet at the station", "b12-06", "b11-06"],
    ["Say goodbye", "b28-14", "b11-05"],
  ]],
];

// Link only to a situation. Never put lesson progress or individual
// selections in the URL. Account links use a different fragment format.
export const isWallLink = hash => /^#wall(?:\/[a-z-]+)?$/.test(hash)
export const wallLink = scene => scene ? "#wall/" + scene.title.toLowerCase().replaceAll(" ", "-") : "#wall"

export function createWall(items, hash = "") {
  const counter = new Map([...REFLEX_SCENARIOS, ...BAILOUT_PHRASES].map(it => [it.id, it]));
  const find = id => counter.get(id) ?? items.get(id);
  // Older cached lessons may be missing a line. Never present half a turn.
  const scenes = situations.map(([title, lines]) => ({
    title,
    pairs: lines.map(([goal, cue, reply]) => ({ goal, cue: find(cue), reply: find(reply), included: true }))
      .filter(pair => pair.cue?.ja && pair.reply?.ja),
  })).filter(scene => scene.pairs.length);
  return { scenes, scene: scenes.find(scene => wallLink(scene) === hash) || scenes[0], recall: false, queue: null };
}

export function selectedPairs(wall) {
  return wall.scene.pairs.filter(pair => pair.included);
}

// Return only the line that should play now. The learner decides when to
// reveal a reply and when to advance. A hint reveals just the question.
export function wallStep(wall, step) {
  if (step === "hint") { wall.hint = true; return; }
  if (step === "reveal") {
    wall.revealed = true;
    return wall.queue[wall.i].reply;
  }
  if (step === "start") {
    wall.queue = selectedPairs(wall);
    wall.i = 0;
  } else if (step === "next") wall.i++;
  if (step === "exit" || wall.i >= wall.queue.length) wall.queue = null;
  wall.hint = wall.revealed = false;
  return wall.queue?.[wall.i].cue;
}

// A small separate print tree keeps controls, hidden answers and unselected
// rows off the sheet even when the browser's Print shortcut is used.
export function wallPaper(wall, esc) {
  const pairs = selectedPairs(wall);
  if (!pairs.length) return "";
  const column = (phrase, blank = false) => `
    <div>${blank ? '<div class="write-reply"></div>' : `<b>${esc(phrase.romaji)}</b>`}
      <span>${esc(phrase.english)}</span></div>`;
  return `<article class="wall-paper" data-count="${pairs.length}">
    <header><strong>Nihongo Ears</strong><span>Phrase wall · ${wall.recall ? "Recall" : "Study"}</span></header>
    <h2>${esc(wall.scene.title)}</h2>
    <p>${wall.recall ? "Say each reply aloud, then write it in romaji." : "Cover the right side. Say a reply aloud, then check it."}</p>
    <div class="paper-columns"><strong>You hear</strong><strong>You say</strong></div>
    ${pairs.map(({ goal, cue, reply }, i) => `
      <section><h3>0${i + 1} &nbsp; ${esc(goal)}</h3>
        <div class="paper-columns">${column(cue)}${column(reply, wall.recall)}</div>
      </section>`).join("")}
    <footer><strong>What could you say next?</strong>
      <p>Hear both sides in Nihongo Ears → Real life → Phrase wall → ${esc(wall.scene.title)}</p>
    </footer>
  </article>`;
}

// Keep audio problems next to the specific play control. Each line has a
// distinct recording in a situation. Only the selected turn renders in a drill.
const audioStatus = (phrase, esc) => `<p class="msg bad" data-wall-audio="${esc(phrase.id)}"></p>`;

export function wallHTML(wall, esc, play) {
  const back = '<button class="btn sm ghost wall-back" data-go="life">← Real life</button>';
  if (!wall.scene) return `${back}<h2>Phrase wall</h2><p>Reconnect and reload to get the phrases.</p>`;
  if (wall.queue) return practiceHTML(wall, esc, play) + wallPaper(wall, esc);

  const n = selectedPairs(wall).length;
  const line = (phrase, side, i) => `
    <div class="wall-line ${side}">
      <button type="button" class="play sm" data-wall-play="${i}" data-side="${side}"
        aria-label="Play ${side === "cue" ? "prompt" : "reply"} · ${esc(phrase.romaji)}">${play}</button>
      <div><small>${side === "cue" ? "You hear" : "You say"}</small>
        <b>${esc(phrase.romaji)}</b><span>${esc(phrase.english)}</span>
        ${audioStatus(phrase, esc)}</div>
    </div>`;
  return `<section class="wall">
    <div class="wall-head">${back}<h2>Phrase wall</h2></div>
    <div class="row wall-picker">
      <label for="wall-scene">Situation</label>
      <select id="wall-scene">${wall.scenes.map((scene, i) => `
        <option value="${i}" ${scene === wall.scene ? "selected" : ""}>${esc(scene.title)}</option>`).join("")}
      </select>
    </div>
    <label class="wall-check" for="wall-recall">
      <input id="wall-recall" type="checkbox" ${wall.recall ? "checked" : ""}>Leave replies blank on paper
    </label>
    <div class="wall-actions">
      <button class="btn primary" data-wall-step="start" ${n ? "" : "disabled"}>Try by ear</button>
      <button class="btn" data-wall-print ${n ? "" : "disabled"}>Print / PDF</button>
    </div>
    <p class="small muted center wall-count">${n ? `${n} of ${wall.scene.pairs.length} selected · 1 page · A4 or Letter` : "Select an exchange to practise or print."}</p>
    <details class="wall-sheets">
      <summary>Ready-made PDFs</summary>
      <p class="small muted">All four exchanges for ${esc(wall.scene.title)}. Study shows replies. Recall leaves them blank.</p>
      ${["A4", "Letter"].map(size => `<div>
        ${["study", "recall"].map(type => `<a href="print/${wallLink(wall.scene).slice(6)}-${type}-${size}.pdf" target="_blank" rel="noopener">${type === "study" ? "Study" : "Recall"} · ${size}</a>`).join("")}
      </div>`).join("")}
    </details>
    <ol class="wall-pairs">
      ${wall.scene.pairs.map(({ goal, cue, reply, included }, i) => `
        <li>
          <label class="wall-check" for="wall-pair-${i}">
            <input type="checkbox" id="wall-pair-${i}" data-wall-pair="${i}" ${included ? "checked" : ""}>
            ${esc(goal)}
          </label>
          ${line(cue, "cue", i)}${line(reply, "reply", i)}
        </li>`).join("")}
    </ol>
  </section>${wallPaper(wall, esc)}`;
}

function practiceHTML(wall, esc, play) {
  const { cue, reply } = wall.queue[wall.i];
  const showCue = wall.hint || wall.revealed;
  return `
    <div class="row session-top">
      <button class="btn sm ghost" data-wall-step="exit" aria-label="Back to phrase wall">✕</button>
      <b>${esc(wall.scene.title)}</b><span class="spacer"></span>
      <span class="muted small">${wall.i + 1} / ${wall.queue.length}</span>
    </div>
    <section class="card flash wall-turn">
      <h2>You hear</h2>
      <div class="play-row">
        <button class="play sm" data-wall-replay aria-label="Replay prompt">${play}</button>
        <button class="btn sm slow-btn" data-wall-slow>0.7× Slow</button>
      </div>
      ${audioStatus(cue, esc)}
      ${showCue ? `<div class="romaji">${esc(cue.romaji)}</div><div class="english">${esc(cue.english)}</div>` :
        '<button class="btn sm ghost" data-wall-step="hint">Show what they said</button>'}
      <h2 class="wall-your-turn">You say</h2>
      <div class="say-front">${esc(reply.english)}</div>
      ${wall.revealed ? `<div class="romaji">${esc(reply.romaji)}</div>
        <button class="play sm" data-wall-answer aria-label="Replay reply · ${esc(reply.romaji)}">${play}</button>
        ${audioStatus(reply, esc)}` :
        '<div class="hint">Try it out loud before you check.</div>'}
    </section>
    ${wall.revealed ? `<button class="btn primary block big actions" data-wall-step="next">${wall.i + 1 === wall.queue.length ? "Back to phrase wall" : "Next exchange"}</button>` :
      '<button class="btn primary block big actions" data-wall-step="reveal">Hear a reply</button>'}`;
}
