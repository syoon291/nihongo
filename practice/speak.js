import { dismissClearedPractice, openPractice, sceneKey } from "./storage.js";
import { makePractice } from "./conversations.js";
import { goalsFor, results, restore, startScene } from "./rehearsal.js";
import { createPlayer } from "./playback.js";

const el = id => document.getElementById(id);
const scenes = makePractice();
const goals = goalsFor(scenes);

let queue, step, phase, reviewing = false, heardPrompt = false;
const store = openPractice(sceneKey, message => {
  el("storage").textContent = message || "Practice is in memory only. Keep this page open to keep your marks.";
});
const session = restore(goals, store.saved);
const save = () => store.save(session);

const transport = ["both", "prompt", "response", "extra-play"];
const player = createPlayer({
  changed(clip) {
    for (const id of transport) {
      const button = el(id);
      button.textContent = clip?.button === id ? "Stop" : button.dataset.label;
    }
    if (clip) el("status").textContent = clip.role + " speaking…";
    else el("status").textContent = guidance();
  },
  heard(clip, last) {
    if (clip.prompt) heardPrompt = true;
    if (last) el(clip.button).dataset.label = el(clip.button).dataset.label.replace(/^Hear/, "Replay");
  },
  failed() {
    el("problem").textContent = "That clip couldn’t play. Read the line aloud or try the recording again.";
    el("transcript").open = true;
  }
});

function guidance() {
  if (phase === "model") return "Repeat the reply aloud, then change one detail.";
  if (phase === "solo") return "Answer aloud before you look.";
  return "";
}

function stop() {
  player.stop();
  el("problem").textContent = "";
}

function play(button) {
  const cancel = player.current?.button === button;
  stop();
  if (cancel) return;
  const goal = queue[Math.min(step, queue.length - 1)];
  const prompt = { prompt: true, src: goal.turn.prompt.src, role: goal.turn.actor, button };
  const reply = { src: (phase === "model" ? goal.model : goal.answer).src, role: "Model", button };
  if (button === "both" && phase === "model") player.play(prompt, reply);
  else if (button === "prompt") player.play(prompt);
  else if (button === "response" && phase !== "solo") player.play(reply);
  else if (button === "extra-play") player.play({ src: goal.scene.extra.src, role: "Model", button });
}

function control(id, label, visible) {
  const button = el(id);
  button.hidden = !visible;
  button.dataset.label = button.textContent = label;
}

function text(tag, value) {
  const node = document.createElement(tag);
  node.textContent = value;
  return node;
}

function line(label, phrase, reply = false) {
  const block = document.createElement("div");
  block.className = reply ? "line reply" : "line";
  const romaji = text("strong", phrase.romaji);
  romaji.lang = "ja-Latn";
  block.append(text("span", label), romaji, text("p", phrase.english));
  return block;
}

function reference(scene) {
  const sheet = el("sheet");
  sheet.classList.add("folded");
  el("reference").setAttribute("aria-expanded", "false");
  sheet.replaceChildren(text("h2", scene.title));
  for (const [index, turn] of scene.turns.entries()) {
    const row = document.createElement("article");
    const columns = document.createElement("div");
    columns.className = "columns";
    columns.append(line(`${index + 1} · ${turn.actor}`, turn.prompt),
      line("One reply", turn.replies[0], true), line("Another reply", turn.replies[1], true));
    row.append(text("h3", turn.cue), columns, text("p", turn.tip));
    sheet.append(row);
  }
  sheet.append(line(scene.extra.goal, scene.extra, true));
}

function updateRail() {
  const { ready, review, checked } = results(goals, session.marks);
  scenes.forEach((scene, i) => {
    const all = goals.filter(goal => goal.scene === scene);
    const count = results(all, session.marks).checked;
    el("scene").options[i].textContent = scene.title + (count ? ` · ${count}/${all.length}` : "");
  });
  el("progress").max = goals.length;
  el("progress").value = checked;
  el("progress-label").textContent = `${checked} of ${goals.length} checked · ${ready.length} ready`;
  el("review").disabled = !review.length;
  el("review").hidden = reviewing && step < queue.length;
  el("review").textContent = `Review missed (${review.length})`;
  el("return").hidden = !reviewing;
  if (reviewing) {
    // Keep the exit beside the active controls, including on narrow screens.
    if (step === queue.length) el("again").before(el("return"));
    else el("review").after(el("return"));
    el("return").classList.remove("primary");
  }
  el("direct-label").hidden = reviewing || step === queue.length;
}

function render(next, focus = true) {
  stop();
  phase = next;
  const { turn, model, answer } = queue[step];
  const shadow = phase === "model";
  const checked = phase === "check";
  const target = shadow ? model : answer;
  el("phase").textContent = turn.actor + " / " +
    (shadow ? "Follow along" : checked ? "Self-check" : "Your turn");
  el("goal").textContent = target.goal[0].toUpperCase() + target.goal.slice(1) + ".";
  el("status").textContent = guidance();
  control("both", "Hear both sides", shadow && turn.prompt.src && model.src);
  control("prompt", "Hear prompt", turn.prompt.src);
  control("response", "Hear reply", (checked || shadow) && target.src);
  el("controls").hidden = transport.slice(0, 3).every(id => el(id).hidden);
  el("prompt").classList.toggle("primary", !shadow && !checked);
  el("read").textContent = shadow ? "Read both lines" : "Read their line";
  el("dialogue").replaceChildren(line(turn.actor, turn.prompt));
  if (shadow) el("dialogue").append(line("You", model, true));
  el("transcript").open = !turn.prompt.src || (shadow && !model.src);
  el("advance").hidden = checked;
  el("advance").textContent = shadow ? "Change one detail →" : "Show one answer";
  el("advance").classList.toggle("primary", !shadow || !model.src);
  el("comparison").hidden = !checked;
  if (checked) {
    el("answer").replaceChildren(line("One way to say it", answer, true));
    el("tip").textContent = turn.tip;
    el("question").textContent = "Did you " + answer.goal + "?";
    el("ready").textContent = step + 1 === queue.length ? "Yes, finish" : "Yes, next →";
  }
  if (focus) el(checked ? "question" : "goal").focus();
}

function finishRound(scene) {
  const { ready, review } = results(queue, session.marks);
  const complete = goals.every(goal => session.marks[goal.key] === true);
  const bothSides = goals.every(goal => goal.scene !== scene || Object.hasOwn(session.marks, goal.key));
  el("result").textContent = complete ? `You marked all ${goals.length} replies ready.`
    : `You marked ${ready.length} of ${queue.length} ready.`;
  el("retry-round").hidden = !review.length;
  el("retry-round").textContent = review.length === 1 ? "Retry 1 reply" : `Retry ${review.length} replies`;
  for (const id of ["swap", "next", "extra"]) el(id).hidden = reviewing;

  let primary, detail;
  if (review.length) {
    primary = "retry-round";
    detail = review.length === 1 ? `Try to ${review[0].answer.goal} without the model reply.`
      : "Try just the replies you marked in this round, with the model hidden.";
  } else if (reviewing) {
    primary = "return";
    detail = "Return to your scene or repeat this set.";
  } else if (bothSides) {
    primary = "next";
    detail = complete ? "For one last challenge, try the extra line below before looking."
      : "You’ve checked both replies to each prompt in this scene.";
  } else {
    primary = "swap";
    detail = "Swap the goals and try the other reply to each prompt.";
  }
  el("result-detail").textContent = detail;
  for (const id of ["retry-round", "swap", "next", "return"]) {
    el(id).classList.toggle("primary", id === primary);
  }
}

function show(focus = true) {
  stop();
  const done = step === queue.length;
  const scene = queue[done ? step - 1 : step].scene;
  el("scene").value = scene.id;
  el("count").textContent = (reviewing ? "Review" : "Turn") +
    ` ${Math.min(step + 1, queue.length)} of ${queue.length}`;
  heardPrompt = false;
  el("setting").hidden = done;
  if (!done) el("setting").textContent = queue[step].turn.cue;
  el("exercise").hidden = done;
  el("finish").hidden = !done;
  reference(scene);
  updateRail();
  if (!done) {
    render(reviewing || session.direct ? "solo" : "model", focus);
    return;
  }
  phase = "done";
  finishRound(scene);
  el("extra-goal").textContent = scene.extra.goal;
  el("extra-details").open = false;
  el("extra-line").replaceChildren(line("You", scene.extra, true));
  control("extra-play", "Hear the line", scene.extra.src);
  if (focus) el("result").focus();
}

function openScene(scene, side, position = 0, focus = true) {
  reviewing = false;
  queue = startScene(goals, scene, side);
  step = position;
  Object.assign(session, { scene: scene.id, side, step });
  save();
  show(focus);
}

function resume(focus = true) {
  openScene(scenes.find(scene => scene.id === session.scene), session.side, session.step, focus);
}

function mark(ready) {
  if (phase !== "check") return;
  session.marks[queue[step].key] = ready;
  step++;
  if (!reviewing) session.step = step;
  save();
  show();
}

for (const scene of scenes) el("scene").append(new Option(scene.title, scene.id));
el("scene").addEventListener("change", event => {
  openScene(scenes.find(scene => scene.id === event.target.value), 1);
});
for (const id of transport) el(id).addEventListener("click", () => play(id));
el("speed").value = String(session.speed);
player.rate = session.speed;
el("speed").addEventListener("change", event => {
  player.rate = session.speed = Number(event.target.value);
  save();
});
el("direct").checked = session.direct;
el("direct").addEventListener("change", event => {
  session.direct = event.target.checked;
  save();
  if (phase !== "check") render(session.direct ? "solo" : "model");
});
el("advance").addEventListener("click", () => {
  if (phase === "model") {
    render("solo");
    if (heardPrompt) play("prompt");
  } else render("check");
});
el("ready").addEventListener("click", () => mark(true));
el("later").addEventListener("click", () => mark(false));
el("retry").addEventListener("click", () => render("solo"));
el("again").addEventListener("click", () => {
  step = 0;
  if (!reviewing) session.step = step;
  save();
  show();
});
el("swap").addEventListener("click", () => openScene(queue[0].scene, 1 - session.side));
el("next").addEventListener("click", () => openScene(scenes[(scenes.indexOf(queue[0].scene) + 1) % scenes.length], 1));
function beginReview(source) {
  const { review } = results(source, session.marks);
  if (!review.length) return;
  reviewing = true;
  queue = review;
  step = 0;
  show();
}
el("review").addEventListener("click", () => beginReview(goals));
el("retry-round").addEventListener("click", () => beginReview(queue));
el("return").addEventListener("click", () => resume());
el("reference").addEventListener("click", () => {
  const folded = el("sheet").classList.toggle("folded");
  el("reference").setAttribute("aria-expanded", String(!folded));
  if (!folded) el("sheet").focus();
});
el("print").addEventListener("click", () => {
  stop();
  try { window.print(); }
  catch {
    el("problem").textContent = "Printing is unavailable. Open Pocket reference to read this scene.";
  }
});
dismissClearedPractice(() => store, stop);
window.addEventListener("pagehide", player.stop);
resume(false);
