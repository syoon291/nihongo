// Reuse one media element across a lesson so the phone owns audio routing.
// No grades or progress changes: this is an unscored listen-and-repeat loop.
export function openWalk(batches, esc, ask) {
  const sheet = document.createElement("dialog");
  sheet.className = "study-sheet";
  sheet.setAttribute("aria-labelledby", "walk-title");
  sheet.innerHTML = `
    <div class="row sheet-head"><h2 id="walk-title">Hands-free</h2><button class="btn sm" data-close>Close</button></div>
    <div class="stack">
      <label for="walk-set">Lesson</label>
      <select id="walk-set">${batches.map(b => `<option>${esc(b.title)}</option>`).join("")}</select>
      <div class="card flash">
        <span class="small muted" data-count></span>
        <div class="romaji"></div><div class="english"></div>
        <button class="btn sm ask-phrase" data-ask>Ask / note</button>
      </div>
      <p role="status">Listen, then repeat during the pause.</p>
      <button class="btn block primary" data-play>Start listening</button>
      <div class="row"><button class="btn block" data-prev>Previous</button><button class="btn block" data-next>Next</button></div>
      <p class="small muted">For glasses or headphones, select them as your phone’s Bluetooth audio output. Keep this screen open for automatic playback. Recordings may need a connection.</p>
    </div>`;
  const find = selector => sheet.querySelector(selector);
  const audio = new Audio();
  const select = find("select"), play = find("[data-play]"), status = find('[role="status"]');
  const list = () => batches[select.selectedIndex].items;
  let i = 0, timer, running = false, completed = false, attempt = 0;
  function show() {
    const it = list()[i];
    find("[data-count]").textContent = (i + 1) + " / " + list().length;
    find(".romaji").textContent = it.romaji;
    find(".english").textContent = it.english;
    find("[data-prev]").disabled = i === 0;
    find("[data-next]").disabled = i === list().length - 1;
  }
  function pause(message = "Paused. Resume to hear this phrase again.") {
    completed = false;
    attempt++;
    running = false;
    clearTimeout(timer);
    audio.pause();
    status.textContent = message;
    play.textContent = "Resume";
  }
  async function start() {
    clearTimeout(timer);
    const token = ++attempt, it = list()[i];
    running = true;
    show();
    play.textContent = "Pause";
    status.textContent = "Listen";
    audio.src = it.audio || "audio/" + it.id + ".mp3";
    try { await audio.play(); }
    catch {
      if (attempt === token) pause("Recording unavailable. Check your connection and retry.");
    }
  }
  function move(delta) {
    if (i + delta < 0 || i + delta >= list().length) return;
    i += delta;
    if (running) start();
    else { pause(); show(); }
  }
  audio.onerror = () => {
    if (running && audio.error) pause("Recording unavailable. Check your connection and retry.");
  };
  audio.onpause = () => {
    if (running && audio.paused && !audio.ended && !audio.error) pause();
  };
  audio.onended = () => {
    if (!running || !audio.ended) return;
    status.textContent = "Your turn · repeat aloud";
    timer = setTimeout(() => {
      if (i + 1 < list().length) return move(1);
      pause("Lesson complete.");
      play.textContent = "Play again";
      completed = true;
    }, Math.min(9000, Math.max(3000, audio.duration * 1600 + 600)));
  };
  function toggle() {
    if (completed) { i = 0; completed = false; }
    if (running) pause();
    else start();
  }
  play.onclick = toggle;
  find("[data-next]").onclick = () => move(1);
  find("[data-prev]").onclick = () => move(-1);
  find("[data-close]").onclick = () => sheet.close();
  find("[data-ask]").onclick = () => { pause(); ask(list()[i]); };
  select.onchange = () => {
    pause("Listen, then repeat during the pause.");
    i = 0;
    play.textContent = "Start listening";
    show();
  };
  sheet.onclose = () => {
    pause();
    audio.removeAttribute("src");
    audio.load();
    sheet.remove();
  };
  document.body.append(sheet);
  show();
  sheet.showModal();
}
