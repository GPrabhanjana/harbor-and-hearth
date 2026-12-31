// Written straight into both pages by vite.config.ts, so it works even when the game's own files don't load.
// For some seconds after each release a server can still miss one of the new files. The page then waits and
// loads itself again, a few times at most, and never once a lobby or a game is on screen.
(function () {
  var KEY = "harbor-reloads", WAITS = [1500, 4000, 8000, 15000], broken = false, waiting = false;
  function tries(set) {
    try {
      if (set === undefined) return Number(sessionStorage.getItem(KEY)) || 0;
      if (set) sessionStorage.setItem(KEY, String(set)); else sessionStorage.removeItem(KEY);
      return Number(sessionStorage.getItem(KEY)) || 0;
    } catch (e) { return WAITS.length; } // Without a count it could reload forever, so it doesn't start.
  }
  function booting() { return !!document.querySelector(".boot"); }
  function busy() { return !!document.querySelector(".table-shell,.lobby-page"); }
  function say(text) { var line = document.querySelector(".boot p"); if (line) line.textContent = text; }
  function again(styles) {
    if (styles) broken = true;
    if (waiting) return;
    waiting = true;
    var done = tries();
    if (done >= WAITS.length) { setTimeout(function () { say("The game is still being updated. Try again in a minute."); }, 0); return; }
    setTimeout(function () { if (booting()) say("Updating the game. One moment…"); }, 0);
    setTimeout(function () {
      waiting = false;
      if (busy() || !broken && !booting() || navigator.onLine === false) return;
      if (tries(done + 1) === done + 1) location.reload();
    }, WAITS[done]);
  }
  addEventListener("error", function (event) {
    var file = event.target;
    if (!file || !file.tagName) return;
    if (file.tagName === "SCRIPT") again(false);
    else if (file.tagName === "LINK" && /stylesheet/.test(file.rel)) again(true);
  }, true);
  // Part of the game that loads later was replaced by a new release while this page stayed open.
  addEventListener("vite:preloadError", function () { again(true); });
  addEventListener("load", function () { setTimeout(function () { if (!broken && !booting()) tries(0); }, 3000); });
})();
