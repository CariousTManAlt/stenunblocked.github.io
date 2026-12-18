/*
 * Gun Spin — lite mode for low-RAM devices (Chromebooks, school laptops).
 *
 * WHAT IT DOES
 * ------------
 * When enabled it trims the three memory/performance levers that live in the
 * loading layer (compiled Unity heap cannot be shrunk from outside):
 *
 *   1. devicePixelRatio is clamped to 1. Unity 2019's framework sizes the
 *      canvas backing store from element size x devicePixelRatio, so on
 *      hi-DPI screens this alone cuts the framebuffer and depth buffer by 4x.
 *      On DPR-1 Chromebooks it is a harmless no-op.
 *   2. The game canvas is capped to a 1024x576 (16:9) box, centred. On a
 *      1366x768 Chromebook that is ~44% fewer pixels to allocate and fill.
 *   3. requestAnimationFrame is throttled to ~30 fps. Game speed is delta-time
 *      based, so the game runs at the same pace; it just redraws half as
 *      often. Physics still ticks at the original fixed 50 Hz, and the
 *      speculative-CCD anti-tunnelling fix from gunspin-tunnel-fix.js covers
 *      whole physics steps, so the ground fix is unaffected.
 *
 * WHEN IT IS ON
 * -------------
 *   - automatically when the browser reports <= 4 GB device memory
 *     (navigator.deviceMemory, Chrome/Edge — typical Chromebook),
 *   - forced on  with  ?lite=1  in the URL,
 *   - forced off with  ?lite=0  (e.g. to compare full quality on the same
 *     machine).
 *
 * Load it AFTER gunspin-tunnel-fix.js and BEFORE UnityLoader.instantiate.
 */
(function () {
  "use strict";

  var qs = window.location.search || "";
  var forcedOn = /[?&]lite=1/.test(qs);
  var forcedOff = /[?&]lite=0/.test(qs);

  // navigator.deviceMemory is Chrome-only and approximate (0.25 .. 8).
  var deviceGB = typeof navigator.deviceMemory === "number" ? navigator.deviceMemory : null;
  var lite = forcedOn || (!forcedOff && deviceGB !== null && deviceGB <= 4);

  window.GunSpinLite = { enabled: lite, deviceMemoryGB: deviceGB };

  if (!lite) {
    if (window.console) window.console.log("[GunSpin lite] off (deviceMemory=" + deviceGB + "GB; force with ?lite=1)");
    return;
  }

  /* 1. Cap render resolution: report devicePixelRatio = 1 to Unity's canvas
   *    sizing code. Non-destructive: on DPR-1 screens this changes nothing. */
  try {
    Object.defineProperty(window, "devicePixelRatio", {
      get: function () { return 1; },
      configurable: true
    });
  } catch (e) {
    if (window.console) window.console.warn("[GunSpin lite] DPR clamp failed", e);
  }

  /* 2. Cap the canvas size: container becomes a centred 1024x576 box.
   *    !important is required because the element has inline width/height. */
  try {
    var css = document.createElement("style");
    css.textContent =
      "#gameContainer{max-width:1024px !important;margin:0 auto !important;" +
      "height:auto !important;aspect-ratio:1024/576 !important;}";
    document.head.appendChild(css);
  } catch (e) {
    if (window.console) window.console.warn("[GunSpin lite] canvas cap failed", e);
  }

  /* 3. Throttle the frame loop to ~30 fps. Unity's main loop, the progress
   *    handler and page scripts all go through rAF, so one wrapper covers
   *    everything. Callbacks are never dropped — just delayed to the next
   *    slot — so loops keep running. */
  try {
    var nativeRAF = window.requestAnimationFrame.bind(window);
    var MIN_FRAME_MS = 1000 / 33;
    var lastDispatch = 0;
    window.requestAnimationFrame = function (cb) {
      function throttled(ts) {
        if (ts - lastDispatch >= MIN_FRAME_MS) {
          lastDispatch = ts;
          cb(ts);
        } else {
          nativeRAF(throttled);
        }
      }
      return nativeRAF(throttled);
    };
  } catch (e) {
    if (window.console) window.console.warn("[GunSpin lite] frame cap failed", e);
  }

  if (window.console) {
    window.console.log("[GunSpin lite] enabled: DPR capped to 1, canvas capped to 1024x576, frame rate capped to ~30 fps");
  }
})();
