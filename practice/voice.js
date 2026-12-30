import { dismissClearedPractice, openPractice, listeningPrefix } from "./storage.js";
import { createPlayer } from "./playback.js";
import { validatePack, startTrial, validTrial, report, voiceIndex, needsReview, recordChoice } from "./trial.js";

const el = id => document.getElementById(id);
const takes = [el("a"), el("b")];
const choices = [...document.querySelectorAll("[data-pick]")];
const say = message => { el("notice").textContent = message; };
const storageWarning = message => {
  el("storage").textContent = message || "Storage unavailable. Finish this round here and save the report before leaving.";
};
let pack, trial, store, ticket = 0;
const played = new Set();

function save() {
  store.save(trial);
}

const player = createPlayer({
  changed(clip) {
    if (el("summary").hidden) updateButtons();
    else {
      for (const button of el("details").querySelectorAll("button")) {
        const active = button === clip?.button;
        button.textContent = active ? "Stop " + (clip.take ? "B" : "A") : button.dataset.label;
        button.toggleAttribute("data-playing", active);
      }
      el("replay-status").textContent = clip
        ? "Phrase " + (clip.index + 1) + " · Playing " + (clip.take ? "B" : "A") : "";
    }
  },
  heard(clip) {
    if (el("summary").hidden) played.add(clip.take);
  },
  failed(clip) {
    const message = "Take " + (clip.take ? "B" : "A") + " couldn’t play. Try it on its own or choose a different pack.";
    if (el("summary").hidden) say(message);
    else el("replay-status").textContent = message;
  }
});
const stop = player.stop;
const cleared = dismissClearedPractice(() => store, () => {
  ticket++;
  stop();
  el("note").value = "";
  pack = trial = store = null;
});

function updateButtons() {
  const active = player.current?.take;
  el("pair").textContent = player.current?.pair ? "Stop pair" : played.size === 2 ? "Replay A then B" : "Play A then B";
  takes.forEach((button, i) => {
    button.toggleAttribute("data-playing", active === i);
    button.toggleAttribute("data-played", played.has(i));
    button.querySelector(".transport").textContent =
      (active === i ? "Stop " : played.has(i) ? "Replay " : "Play ") + (i ? "B" : "A");
  });
  el("heard").textContent = played.size === 2 ? "Both heard" : "Listen to both takes";
  choices.forEach(button => {
    const pick = trial?.picks[trial.index];
    button.disabled = played.size < 2;
    const selected = button.dataset.pick === "review" ? trial && needsReview(trial, trial.index) :
      String(pick) === button.dataset.pick;
    button.setAttribute("aria-pressed", selected ? "true" : "false");
  });
  el("next").disabled = trial?.picks[trial.index] == null;
}

function play(index, take, button) {
  const pair = take === "pair";
  const cancel = player.current?.button === button ||
    (el("summary").hidden && player.current?.take === take);
  stop();
  if (cancel) return;
  say("");
  const clips = (pair ? [0, 1] : [take]).map(slot => {
    const src = "data:audio/mpeg;base64," + pack.samples[index].clips[voiceIndex(trial, index, slot)];
    return { src, index, take: slot, pair, button };
  });
  player.play(...clips);
}

function show(index, focus = true) {
  stop();
  played.clear();
  trial.index = index;
  if (trial.picks[index] !== null) { played.add(0); played.add(1); }
  const row = pack.samples[index];
  el("trial").hidden = false;
  el("summary").hidden = true;
  el("count").textContent = `Phrase ${index + 1} of ${pack.samples.length}`;
  el("progress").max = pack.samples.length;
  el("progress").value = trial.picks.filter(p => p !== null).length;
  el("phrase").textContent = row.text;
  el("meaning").textContent = row.gloss;
  el("note").value = trial.notes[index];
  el("prev").disabled = index === 0;
  el("next").textContent = index < pack.samples.length - 1 ? "Next phrase" : "Reveal voices";
  updateButtons();
  if (focus) el("phrase").focus();
  save();
}

function line(parent, tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
}

function reveal() {
  const data = report(pack, trial);
  stop();
  el("trial").hidden = true;
  el("summary").hidden = false;
  const result = el("result");
  result.replaceChildren();
  data.voices.forEach((voice, i) => line(result, "h3", `${voice} · ${data.totals[i]} preferred`));
  line(result, "p", `${data.ties} with no preference · ${data.flagged} to check`);
  const metrics = document.createElement("details");
  line(metrics, "summary", "Recording size and generation time");
  line(metrics, "p", `${data.voices[1]} · ${data.candidateAudioSeconds}s of recorded speech · ${(data.candidateBytes / 1000).toFixed(1)} kB of audio in this pack.`);
  if (data.candidateInferenceSeconds === null) {
    line(metrics, "p", "These are supplied recordings. Generation time was not measured.");
  } else {
    const load = data.modelLoadSeconds == null ? "" : ` Model loading took another ${data.modelLoadSeconds}s.`;
    line(metrics, "p", `Generating the audio took ${data.candidateInferenceSeconds}s (${data.generationSpeed}× real time), excluding setup and encoding.` + load);
  }
  result.append(metrics);
  if (data.flagged) line(result, "p", "Check flagged pronunciations with a fluent speaker. Your course audio is unchanged.");
  el("details").replaceChildren();
  el("flagged").checked = false;
  el("flagged").disabled = !data.flagged;
  el("replay-status").textContent = "";
  for (const [index, row] of data.rows.entries()) {
    const article = document.createElement("article");
    article.toggleAttribute("data-flagged", row.review);
    line(article, "h3", (index + 1) + ". " + row.text);
    line(article, "p", row.gloss);
    const alsoReview = row.review && trial.picks[index] !== "review" && "Check pronunciation";
    line(article, "p", [row.result, alsoReview, row.note].filter(Boolean).join("\n"));
    const controls = document.createElement("div");
    controls.className = "row";
    for (const [take, label] of [[0, "A · " + row.A], [1, "B · " + row.B], ["pair", "Replay A then B"]]) {
      const button = document.createElement("button");
      button.dataset.label = button.textContent = label;
      button.addEventListener("click", () => play(index, take, button));
      controls.append(button);
    }
    article.append(controls);
    el("details").append(article);
  }
  el("heading").focus();
}

async function use(value, id) {
  const next = validatePack(value);
  const bytes = new TextEncoder().encode(JSON.stringify(next));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  if (id !== ticket) return;
  const key = listeningPrefix + Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  pack = next;
  el("storage").textContent = "";
  store = openPractice(key, storageWarning);
  trial = validTrial(store.saved, pack.samples.length) ? store.saved : startTrial(pack);
  say("");
  el("packs").open = false;
  show(trial.index, id > 1);
}

takes.forEach((button, i) => button.addEventListener("click", () => play(trial.index, i, button)));
el("pair").addEventListener("click", () => play(trial.index, "pair", el("pair")));
for (const id of ["slow", "review-slow"]) el(id).addEventListener("change", event => {
  el("slow").checked = el("review-slow").checked = event.target.checked;
  player.rate = event.target.checked ? .8 : 1;
});
el("flagged").addEventListener("change", () => {
  stop();
  for (const article of el("details").children) {
    article.hidden = el("flagged").checked && !article.hasAttribute("data-flagged");
  }
});
choices.forEach(button => button.addEventListener("click", () => {
  if (played.size < 2) return;
  const choice = button.dataset.pick;
  recordChoice(trial, choice === "tie" || choice === "review" ? choice : Number(choice));
  el("progress").value = trial.picks.filter(p => p !== null).length;
  save();
  updateButtons();
}));
el("note").addEventListener("input", () => {
  trial.notes[trial.index] = el("note").value;
  save();
});
el("prev").addEventListener("click", () => show(trial.index - 1));
el("next").addEventListener("click", () => {
  if (trial.index + 1 < pack.samples.length) show(trial.index + 1);
  else if (trial.picks.includes(null)) show(trial.picks.indexOf(null));
  else reveal();
});
el("listen").addEventListener("click", () => show(0));
el("reset").addEventListener("click", () => {
  if (!confirm("Clear this round and shuffle the takes? Save the report first if you want to keep it.")) return;
  trial = startTrial(pack);
  show(0);
});
el("save").addEventListener("click", () => {
  if (cleared()) return;
  const data = new Blob([JSON.stringify(report(pack, trial), null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(data);
  link.download = "listening-report.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
});
el("file").addEventListener("change", async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = "";
  const id = ++ticket;
  el("pack-error").textContent = "";
  el("file").removeAttribute("aria-invalid");
  try {
    if (file.size > 24 * 1024 ** 2) throw Error("Choose a listening pack smaller than 24 MB.");
    await use(JSON.parse(await file.text()), id);
  } catch (error) {
    if (id !== ticket) return;
    const problem = error instanceof SyntaxError ? "This is not valid JSON. Try another recording pack." : error.message;
    el("pack-error").textContent = problem + (pack ? " Your current round is unchanged." : "");
    el("file").setAttribute("aria-invalid", "true");
    el("packs").open = true;
    el("pack-error").scrollIntoView({ block: "nearest" });
  }
});
addEventListener("pagehide", stop);
async function boot() {
  const id = ++ticket;
  try {
    const response = await fetch("./recordings.json");
    if (!response.ok) throw Error("Missing trial");
    await use(await response.json(), id);
  } catch {
    if (id !== ticket) return;
    say("Couldn’t load the recordings. Reconnect and reload, or open a saved pack below.");
    el("packs").open = true;
  }
}
boot();
