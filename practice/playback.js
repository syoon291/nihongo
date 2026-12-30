// One player per gesture, reused across a pair. A stopped clip never counts as
// heard, and a late rejection cannot interrupt a newly selected recording.
export function createPlayer({ changed, heard, failed, createAudio = () => new Audio() }) {
  let player = null;
  let current = null;
  let speed = 1;

  function stop() {
    if (!player) return;
    const audio = player;
    player = current = null;
    audio.onended = audio.onerror = null;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
    changed(null);
  }

  function play(...queue) {
    stop();
    if (!queue.length) return;
    let audio;
    try { audio = createAudio(); }
    catch { failed(queue[0]); return; }
    player = audio;

    function next() {
      const clip = current = queue.shift();
      const active = () => audio === player && clip === current;
      const reject = () => {
        if (!active()) return;
        stop();
        failed(clip);
      };
      audio.onerror = reject;
      audio.onended = () => {
        if (!active()) return;
        heard(clip, !queue.length);
        if (!active()) return;
        if (queue.length) next();
        else stop();
      };
      changed(clip);
      try {
        audio.src = clip.src;
        audio.playbackRate = speed;
        audio.play().catch(reject);
      } catch { reject(); }
    }
    next();
  }

  return {
    stop, play,
    get current() { return current; },
    set rate(value) {
      speed = value;
      if (player) player.playbackRate = value;
    }
  };
}
