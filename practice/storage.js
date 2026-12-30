export const sceneKey = "nihongo.conversations.v1";
export const listeningPrefix = "nihongo.listening.v1.";

// Keep the exact bytes last read or saved. A cleared key also invalidates an
// open tab, so its next keystroke cannot restore a discarded listening note.
export function openPractice(key, warn, storage = () => localStorage) {
  let snapshot, saved;
  try {
    const raw = storage().getItem(key);
    saved = JSON.parse(raw);
    snapshot = raw;
  } catch { warn(); }
  return {
    saved,
    expired(event) {
      if (snapshot == null) return false;
      try {
        const db = storage();
        if (event?.type === "storage") {
          return event.storageArea === db && event.newValue === null && (event.key === key || event.key === null);
        }
        const current = db.getItem(key);
        // A page returning from the back/forward cache can miss a clear
        // followed by a fresh round. Never redisplay its old contents.
        return current === null || (event?.persisted && current !== snapshot);
      } catch { return false; }
    },
    save(value) {
      try {
        if (snapshot === undefined) return warn();
        const store = storage();
        if (store.getItem(key) !== snapshot) {
          warn("Practice changed in another tab. Changes here won’t save. Copy any notes you need, then reload.");
          return;
        }
        const next = JSON.stringify(value);
        if (next !== snapshot) store.setItem(key, next);
        snapshot = next;
      } catch { warn(); }
    }
  };
}

export function clearPractice(store = localStorage) {
  const keys = [];
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (key === sceneKey || (key?.startsWith(listeningPrefix) &&
        /^[a-f0-9]{64}$/.test(key.slice(listeningPrefix.length)))) keys.push(key);
  }
  for (const key of keys) store.removeItem(key);
}

// A clear in Settings must also dismiss saved notes in open or restored
// practice pages. Wait for an explicit reload before creating a new session.
export function dismissClearedPractice(current, stop) {
  let dismissed = false;
  function check(event) {
    if (dismissed || !current()?.expired(event)) return dismissed;
    dismissed = true;
    stop();
    const notice = document.createElement("p");
    notice.setAttribute("role", "status");
    notice.textContent = "Practice data was cleared or replaced in another tab.";
    const link = document.createElement("a");
    link.href = location.pathname;
    link.className = "back";
    link.textContent = "Reload practice";
    document.querySelector("main").replaceChildren(notice, link);
    link.focus();
    return true;
  }
  window.addEventListener("storage", check);
  window.addEventListener("pageshow", check);
  return check;
}
