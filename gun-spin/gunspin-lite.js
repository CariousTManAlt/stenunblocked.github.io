/*
 * Gun Spin — lite mode for low-RAM devices (Chromebooks, school laptops).
 *
 * WHAT IT DOES
 * ------------
 * When enabled it trims the memory/performance levers that live in the
 * loading layer (the compiled Unity WASM heap cannot be shrunk from outside):
 *
 *   1. devicePixelRatio is clamped to 1. Unity 2019's framework sizes the
 *      canvas backing store from element size x devicePixelRatio, so on
 *      hi-DPI screens this alone cuts the framebuffer and depth buffer by
 *      4x — LESS RAM and fewer pixels to rasterize every frame, so fps goes
 *      UP. On DPR-1 Chromebooks it is a harmless no-op.
 *   2. The game canvas is capped to a centred 1024x576 (16:9) box, sized to
 *      FIT THE VIEWPORT: the game block's width is the smallest of
 *      100% of the window, the 1024px cap, and the widest 16:9 box whose
 *      height still leaves room for the footer (with the fullscreen button),
 *      the links below it and browser chrome. On a 1366x768 Chromebook that
 *      is still ~44% fewer pixels to allocate and fill every frame — LESS
 *      RAM and higher fps — and the footer/button can no longer be pushed
 *      below the bottom edge of short screens.
 *   3. The frame loop is NOT throttled. requestAnimationFrame runs free, so
 *      the game renders at whatever the browser vsync allows (usually the
 *      display's native refresh rate). The lighter GPU/CPU load from 1+2 is
 *      what buys the extra fps on a Chromebook — a 4x-DPI framebuffer is
 *      often the main reason a Unity WebGL page drops below 60. (An earlier
 *      version throttled to ~30 fps to save battery; that cap is gone —
 *      maximum fps requested.)
 *
 * Game speed, physics timing and the tunnel fix are unaffected: physics
 * still ticks at the original fixed 50 Hz and the fix covers whole physics
 * steps regardless of frame rate.
 *
 * WHEN IT IS ON
 * -------------
 *   - automatically when the browser reports <= 4 GB device memory
 *     (navigator.deviceMemory, Chrome/Edge — typical Chromebook),
 *   - forced on  with  ?lite=1  in the URL,
 *   - forced off with  ?lite=0  (full native resolution, e.g. to compare).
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

  /* 2. Cap the canvas size AND keep the page inside the viewport. The whole
   *    .webgl-content block (game box + footer with the fullscreen button)
   *    gets a width that is the smallest of:
   *      - 100% of the window (narrow screens),
 *      - the 1024px cap,
   *      - the widest 16:9 box whose height still leaves ~170px for the
   *        footer (fullscreen button!), the links below it and browser
   *        chrome. Without that third term the 1024x576 box can push the
   *        footer below the bottom edge of a short Chromebook screen, which
   *        made the fullscreen button impossible to see or click.
   *    !important is required because the element has inline width/height. */
  try {
    var css = document.createElement("style");
    css.textContent =
      ".webgl-content{width:min(100%, 1024px, calc((100vh - 170px) * 16 / 9)) !important;" +
      "margin:0 auto !important;}" +
      "#gameContainer{width:100% !important;height:auto !important;" +
      "aspect-ratio:1024/576 !important;margin:0 auto !important;}";
    document.head.appendChild(css);
  } catch (e) {
    if (window.console) window.console.warn("[GunSpin lite] canvas cap failed", e);
  }

  /* 3. No frame-loop throttle: requestAnimationFrame is left untouched so the
   *    game renders at the browser's vsync (native refresh rate). The pixel
   *    savings from steps 1+2 are what raise fps on a Chromebook. */

  if (window.console) {
    window.console.log("[GunSpin lite] enabled: DPR capped to 1, canvas capped to 1024x576 (viewport-fit), frame loop UNCAPPED (max fps)");
  }
})();
