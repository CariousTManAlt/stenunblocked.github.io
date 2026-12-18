/*
 * Gun Spin — Fullscreen feature (gunspin-fullscreen.js)
 *
 * WHAT IT ADDS
 * ------------
 *   - A real fullscreen TOGGLE: the footer button (and the F key) now enter
 *     AND exit fullscreen, with state tracked via the fullscreenchange event.
 *     The old onclick used Unity's SetFullscreen(1), which can only enter —
 *     the only way out was Esc.
 *   - The F key is a shortcut: press F anytime to toggle.
 *   - A fullscreen stylesheet so the canvas fills the whole screen while
 *     fullscreen — this also overrides the lite mode 1024x576 cap (which is
 *     otherwise still applied by its !important rules and would leave the
 *     game boxed in the middle of a fullscreen page).
 *   - devicePixelRatio stays clamped to 1 in lite mode even in fullscreen,
 *     so fullscreen renders at CSS-pixel resolution (e.g. 1366x768) — the
 *     maximum-fps behaviour is preserved, not traded away for sharpness.
 *   - Vendor-prefixed fallbacks (webkitRequestFullscreen / -webkit-full-screen
 *     / Escape-style exit) for older Chrome/Safari-based browsers.
 *
 * It does NOT touch the game, UnityLoader, the tunnel fix or lite mode's
 * logic; it only adds event listeners and CSS. ES5, every step in try/catch,
 * fail-safe: if anything throws, the footer button falls back to Unity's
 * stock SetFullscreen(1) (see index.html).
 *
 * Load it AFTER gunspin-lite.js (so its fullscreen CSS lands after lite's
 * cap and wins) and anywhere before the footer button is clicked.
 */
(function () {
  "use strict";

  var log = function (msg) { if (window.console) window.console.log("[GunSpin fullscreen] " + msg); };
  var warn = function (msg) { if (window.console) window.console.warn("[GunSpin fullscreen] " + msg); };

  /* --- helpers: cross-browser fullscreen API (standard + vendor prefixes) --- */

  function targetEl() {
    try {
      return document.getElementById("gameContainer") || document.querySelector(".webgl-content") || document.documentElement;
    } catch (e) { return document.documentElement; }
  }

  function fsElement() {
    return document.fullscreenElement || document.webkitFullscreenElement ||
           document.mozFullScreenElement || document.msFullscreenElement || null;
  }

  function isFullscreen() { return !!fsElement(); }

  function requestOn(el) {
    if (el.requestFullscreen) return el.requestFullscreen();
    if (el.webkitRequestFullscreen) return el.webkitRequestFullscreen();
    if (el.mozRequestFullScreen) return el.mozRequestFullScreen();
    if (el.msRequestFullscreen) return el.msRequestFullscreen();
    throw new Error("Fullscreen API unavailable");
  }

  function exitAll() {
    var d = document;
    if (d.exitFullscreen) return d.exitFullscreen();
    if (d.webkitExitFullscreen) return d.webkitExitFullscreen();
    if (d.mozCancelFullScreen) return d.mozCancelFullScreen();
    if (d.msExitFullscreen) return d.msExitFullscreen();
  }

  /* --- public API --- */

  function enter() {
    if (isFullscreen()) return;
    try {
      requestOn(targetEl());
      log("entering fullscreen");
    } catch (e) {
      warn("enter failed (" + (e && e.message) + "); falling back to Unity SetFullscreen");
      try { if (window.gameInstance && window.gameInstance.SetFullscreen) window.gameInstance.SetFullscreen(1); } catch (e2) {}
    }
  }

  function exit() {
    if (!isFullscreen()) return;
    try {
      exitAll();
      log("exiting fullscreen");
    } catch (e) { warn("exit failed", e); }
  }

  function toggle() {
    if (isFullscreen()) exit(); else enter();
  }

  window.GunSpinFullscreen = {
    toggle: toggle,
    enter: enter,
    exit: exit,
    isFullscreen: isFullscreen
  };

  /* --- stylesheet: fill the screen, and beat lite mode's 1024x576 cap ---
   * lite mode caps the container with #gameContainer{max-width:1024px !important;
   * height:auto !important; aspect-ratio:1024/576 !important; margin:0 auto !important;}.
   * :fullscreen adds specificity AND these rules come later in the document,
   * so fullscreen fills the entire screen in both lite and non-lite modes. */
  try {
    var css = document.createElement("style");
    css.textContent =
      "#gameContainer:fullscreen,#gameContainer:-webkit-full-screen,#gameContainer:-moz-full-screen,#gameContainer:-ms-fullscreen{" +
      "width:100vw !important;height:100vh !important;max-width:none !important;" +
      "margin:0 !important;aspect-ratio:auto !important;background:#000;}";
    document.head.appendChild(css);
  } catch (e) { warn("fullscreen stylesheet failed", e); }

  /* --- keyboard shortcut: F toggles (Esc exits natively via the browser) --- */
  try {
    document.addEventListener("keydown", function (ev) {
      if (!ev || ev.defaultPrevented) return;
      if (ev.ctrlKey || ev.altKey || ev.metaKey) return;
      var k = (typeof ev.key === "string" ? ev.key : "").toLowerCase();
      if (k !== "f") return;
      var tag = (document.activeElement && document.activeElement.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      toggle();
    });
  } catch (e) { warn("F-key shortcut failed", e); }

  /* --- state logging: Esc and the browser's own UI are respected, and this
   * keeps the console honest about which mode the game is actually in. --- */
  try {
    var onFsChange = function () {
      log(isFullscreen() ? "fullscreen ON (canvas fills the screen)" : "fullscreen OFF (windowed)");
    };
    document.addEventListener("fullscreenchange", onFsChange);
    document.addEventListener("webkitfullscreenchange", onFsChange);
    document.addEventListener("mozfullscreenchange", onFsChange);
    document.addEventListener("MSFullscreenChange", onFsChange);
  } catch (e) { warn("fullscreenchange listener failed", e); }

  log("ready — footer button and F key toggle fullscreen");
})();
