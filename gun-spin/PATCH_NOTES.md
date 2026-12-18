# Gun Spin — high-speed "ground drops out" fix (v2: speculative CCD)

## Changelog of this fix

- **v1 (replaced)** — changed `TimeManager.fixedDeltaTime` 0.02 → 0.005 (200 Hz
  physics). It stopped the tunnelling, but it also changed how often every
  per-physics-step piece of game code runs (4× more `FixedUpdate` calls per
  second), which made the gun behave like it weighed a ton — barely reacting to
  recoil, effectively unplayable. **v1 is fully reverted.**
- **v2 (current)** — the gun's rigidbodies are switched to Unity's third
  collision detection mode, **Continuous Speculative**. The physics timestep
  stays exactly at the shipped 0.02 s, so every per-step value, fire rate,
  recoil and movement feel is **byte-for-byte the original game**. Only the
  anti-tunnelling behaviour of the gun's own rigidbodies changes.
- **lite mode (added after v2)** — `gunspin-lite.js` trims memory/performance
  for low-RAM devices (Chromebooks). See the "Lite mode" section below. It does
  not interact with the tunnel fix: physics still ticks at the original fixed
  50 Hz and speculative CCD covers whole physics steps regardless of frame rate.
- **lite mode update** — the ~30 fps frame throttle that the first lite-mode
  version applied has been **removed** (maximum fps requested). The two RAM
  savings (DPR clamp + canvas cap) remain, and by shrinking the per-frame pixel
  load they now *raise* fps on a Chromebook instead of limiting it.

## What was actually wrong

Gun Spin is a 2D-physics game built with **Unity 2019.2.2f1**. Inspecting the
serialized data showed:

| object | `m_BodyType` | `m_CollisionDetection` |
| --- | --- | --- |
| gameplay gun prefabs (`Arma1`…`Arma18`) | Dynamic | **Continuous** (1) |
| grounds/platforms (`suelo1..8`, `medio*`, `fondo*`) | **Kinematic** | Discrete |
| menu display guns (`Arma1Menu`…`Arma4Menu`) | Static | Continuous |

The gun **already had** swept CCD (Continuous) — and it did nothing, because
Unity 2D's swept (time-of-impact) CCD only protects a moving body against
colliders that have **no rigidbody attached**. Every ground in this game carries
its own **kinematic** `Rigidbody2D`, so the gun-vs-ground pair was still solved
discretely: at high speed the gun travels more than the collider depth in one
0.02 s step, lands on the far side of the ground, and falls forever — the
*"the ground just dropped out from under me"* symptom. (The developer clearly
tried this route once: the menu guns also have Continuous set — on Static
bodies, where it can never do anything.)

## The fix

`m_CollisionDetection` on the 18 gameplay gun prefabs: `1 (Continuous)` →
`2 (Continuous Speculative)`.

Speculative collision detection does not try to sweep the body; instead it
inflates the body's collision AABB over its **entire predicted path for the
step** and generates contacts before penetration can happen. It works against
**all** body types — dynamic, kinematic and static — so the gun now collides
with the kinematic grounds even in a single 0.02 s step, no matter how fast it
moves. It is also exactly what Unity documents for fast-moving 2D objects.

Nothing else changes:

- `TimeManager.fixedDeltaTime` stays **0.02** (original 50 Hz physics).
- All 184 other rigidbodies (grounds, casings, ammo box, backgrounds, menu
  guns) are untouched.
- Mass, drag, gravity scale, constraints, sleeping mode — all identical.

## How it is delivered: `gunspin-tunnel-fix.js` (runtime patch)

The real fix lives in a 31 MB compiled Unity data file, so the repo ships
**`gunspin-tunnel-fix.js`**, which applies the patch **in the browser at load
time**:

1. `index.html` loads it right after `UnityLoader.js` and before
   `UnityLoader.instantiate(...)`.
2. It wraps `UnityLoader.Compression.decompress` — the one function every
   downloaded build file passes through (including files replayed from
   UnityLoader's IndexedDB cache, so returning visitors are covered too).
3. When it sees the game's `UnityWebData1.0` data container it extracts the
   `data.unity3d` UnityFS bundle, parses its header and block table, and
   decompresses **only the single 128 KB LZ4 block** that contains the 18
   serialized gun `Rigidbody2D` components inside `sharedassets2.assets`
   (the ~600 MB asset stream is never inflated).
4. At 18 known absolute offsets it verifies the **full 56-byte signature** of
   each gun rigidbody (GameObject pathID + body type + mass + drag + angular
   drag + gravity scale + material + interpolate + sleeping mode + collision
   detection) and flips one byte per gun: the `m_CollisionDetection` int32 low
   byte `01` → `02`. 18 bytes change in total.
5. It re-serialises the bundle (the touched block re-stored uncompressed, all
   other 4,620 blocks byte-identical) and rebuilds the container. Patching
   takes ~30 ms and adds ~120 KB of download size.

The script is **fail-safe and idempotent**: every signature is verified before
anything is written; on any surprise (different build, corrupted download,
partially patched data) it serves the original bytes unchanged, so the worst
case is the game running exactly as before, unfixed. If the server-side data
file is ever replaced with an already-patched build, the script detects the
patched values and no-ops.

## Lite mode for low-RAM devices (`gunspin-lite.js`)

Most of the game's RAM is its compiled WebAssembly heap, which cannot be
shrunk from outside the build. What the loading layer *can* trim are the
levers around it, and `gunspin-lite.js` applies them **only on devices that
need it**:

| trigger | behaviour |
| --- | --- |
| browser reports ≤ 4 GB `navigator.deviceMemory` (typical Chromebook) | lite mode on automatically |
| URL ends with `?lite=1` | lite mode forced on (any device) |
| URL ends with `?lite=0` | lite mode forced off (compare full quality) |
| anything else (desktop with > 4 GB) | untouched, full resolution and frame rate |

When enabled it does the following:

1. **`devicePixelRatio` clamped to 1.** Unity 2019 sizes the canvas backing
   store from element size × devicePixelRatio, so on hi-DPI screens this cuts
   the framebuffer + depth buffer ~4×. On DPR-1 Chromebooks it is a no-op.
2. **Canvas capped to a centred 1024×576 (16:9) box.** On a 1366×768
   Chromebook that is ~44% fewer pixels to allocate and fill every frame.
   The game stretches slightly to the box; gameplay is unchanged.
3. **Frame loop NOT throttled — maximum fps.** `requestAnimationFrame` is
   left untouched, so the game renders at the browser's vsync (usually the
   display's native refresh rate). The reduced pixel load from 1+2 frees RAM
   *and* raises fps on a Chromebook — a 4×-DPI framebuffer is often the main
   reason a Unity WebGL page drops below 60. (An earlier version throttled to
   ~30 fps to save battery; that cap is removed.)

Everything is ES5, wrapped in try/catch, and loaded before
`UnityLoader.instantiate`. To remove lite mode entirely, delete the
`<script src="gunspin-lite.js"></script>` line from `index.html`.

## What was changed in this folder

- `gunspin-tunnel-fix.js` — **the tunnel fix** (patches the 18 gun rigidbodies
  to Continuous Speculative at load time).
- `gunspin-lite.js` — **lite mode** for low-RAM devices: DPR clamp + canvas
  cap for RAM savings, frame loop left uncapped for maximum fps (new).
- `index.html` — loads `gunspin-tunnel-fix.js` after `UnityLoader.js`, loads
  `gunspin-lite.js` before `UnityLoader.instantiate(...)`; documentation
  comment updated. No other behaviour change.
- `PATCH_NOTES.md` — this file.
- `GunSpin WebGL FinalVersion.data.unityweb`,
  `GunSpin WebGL FinalVersion.wasm.code.unityweb`,
  `GunSpin WebGL FinalVersion.wasm.framework.unityweb`, `UnityLoader.js`,
  `game.json` — **byte-identical to the upstream build** (both fixes are
  applied at load time to the in-memory copy; the files on disk are never
  modified).

## How it was verified

1. **Byte-level (Node)** — ran the exact script that ships in the repo against
   the original repo data file: patch produced in ~27 ms, input not mutated,
   size delta exactly the expected +122,740 bytes (uncompressed blocksInfo +
   uncompressed patch block), re-patching the patched file is a no-op,
   non-data files pass through untouched.
2. **Structural (UnityPy)** — loaded the script's output with UnityPy and read
   every object back:
   - all 18 `Arma1..Arma18` rigidbodies: `m_CollisionDetection = 2`, body type
     and every other field unchanged;
   - all other 184 rigidbodies (grounds still Kinematic/Discrete, menu guns,
     casings, ammo box): completely unchanged;
   - `TimeManager`: `fixedDeltaTime = 0.02`, `maximumDeltaTime = 0.1`,
     `timeScale = 1.0`, `maxParticleDT = 0.03` — untouched;
   - all other container entries byte-identical to upstream.
3. **Runtime boot (headless Chromium, WebGL 2.0)** — served the *original*
   repo build files plus only the fix script: console showed the fix
   installing and applying, then a clean boot (`Loading player data from
   data.unity3d` → `Initialize engine version: 2019.2.2f1` → `Creating WebGL
   2.0 context` → `Input Manager initialize`), no data-file or decompression
   errors, and a rendered game menu. The page was then reloaded to exercise
   the IndexedDB cache path — the fix applied there too.

> Not verified in-sandbox: extended high-speed gameplay to top speed (not
> feasible headlessly). Speculative contacts are the standard Unity 2D
> mechanism for exactly this failure mode, and unlike v1 they do not alter any
> timing that the game's own per-step code depends on.

## Deploying a pre-patched data file instead (optional)

If you would rather bake the fix into the data file server-side and drop the
runtime script, run this repo's script in Node against the data file, upload
the result as `gun-spin/GunSpin WebGL FinalVersion.data.unityweb`, and delete
`gunspin-tunnel-fix.js` + its `<script>` line in `index.html`. The script's
idempotence check makes both deployment styles compatible.

## Reverting

The tunnel patch changes exactly 18 bytes inside the in-memory data file and
nothing else. Deleting the `<script src="gunspin-tunnel-fix.js"></script>`
line from `index.html` restores the stock game completely; deleting the
`<script src="gunspin-lite.js"></script>` line additionally restores full
resolution and frame rate.
