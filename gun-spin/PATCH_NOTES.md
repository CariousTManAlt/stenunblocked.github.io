# Gun Spin — high-speed "ground drops out" fix (v3: static grounds + swept CCD)

## Changelog of this fix

- **v1 (replaced)** — changed `TimeManager.fixedDeltaTime` 0.02 → 0.005 (200 Hz
  physics). It stopped the tunnelling, but it also changed how often every
  per-physics-step piece of game code runs (4× more `FixedUpdate` calls per
  second), which made the gun behave like it weighed a ton — barely reacting to
  recoil, effectively unplayable. **v1 is fully reverted.**
- **v2 (replaced)** — the gun's rigidbodies were switched to Unity's third
  collision detection mode, **Continuous Speculative**, keeping the physics
  timestep at the shipped 0.02 s. Speculative contacts cover the whole swept
  path of a step against any body type, which fixed moderate speeds — but
  speculative contacts still depend on the contact solver to push the body out
  of a predicted overlap within the same step, and at extreme speeds that
  single-step correction is no longer enough. **Tunnelling returned at top
  speed. v2 is superseded by v3.**
- **v3 (current)** — the **ground** rigidbodies are switched from **Kinematic**
  to **Static**. This re-arms the gun's own shipped swept CCD (see below),
  which cannot tunnel at any speed and needs **no speed cap**. The gun's
  serialized data is left byte-for-byte as shipped.
- **lite mode** — `gunspin-lite.js` trims memory/performance for low-RAM
  devices (Chromebooks): devicePixelRatio clamp + 1024×576 canvas cap, frame
  loop left uncapped (maximum fps). It does not interact with the tunnel fix:
  physics still ticks at the original fixed 50 Hz and swept CCD covers whole
  physics steps regardless of frame rate.

## What was actually wrong

Gun Spin is a 2D-physics game built with **Unity 2019.2.2f1**. Inspecting the
serialized data (full type trees read with UnityPy) showed:

| object | `m_BodyType` | `m_CollisionDetection` |
| --- | --- | --- |
| gameplay gun prefabs (`Arma1`…`Arma18`) | Dynamic | Continuous (swept) |
| solid grounds/platforms (`suelo*`, 80 of them) | **Kinematic** | Discrete |
| other grounds/backgrounds (`medio*`, `fondo*`, 93) | Static | Discrete |
| script-moved objects (`Creator`, `Remover`, `banderin`) | Kinematic | — |
| ammo box (`BoxAmmo`), casings (`casquillo*`) | Static / Dynamic | Discrete |
| menu display guns (`Arma1Menu`…`Arma4Menu`) | Dynamic | Continuous |

(Serialized `m_BodyType` encoding in this build: 0 = Dynamic, 1 = Kinematic,
2 = Static — confirmed by correlating every rigidbody with its behaviour:
the guns and casings must be Dynamic to move under gravity, the script-moved
platform spawner/remover are Kinematic, and the immovable pickups/decorations
are Static.)

The gun **already had** swept CCD (Continuous) — the strongest anti-tunnelling
mode, which computes the exact time-of-impact within a physics step and
repositions the body at the first contact point. But Unity 2D's swept CCD
(Box2D TOI) only runs for a moving **dynamic** body against **static** bodies.
The solid grounds the gun lands on (`suelo*`) each carry their own **kinematic**
`Rigidbody2D`, and kinematic bodies are excluded from the TOI sweep. So the
gun-vs-ground pair was solved discretely: at high speed the gun travels further
than the collider depth in one 0.02 s step, lands on the far side of the
ground, and falls forever — the *"the ground just dropped out from under me"*
symptom.

v2's speculative contacts improved moderate speeds because they cover the
whole swept path against any body type — but they still rely on the contact
solver to push the gun out of a predicted overlap within the same step, and at
top speed that single-step correction is no longer enough.

## The fix (v3)

`m_BodyType` on the 80 kinematic ground rigidbodies: `1 (Kinematic)` →
`2 (Static)`.

Static and kinematic are collision-equivalent for immovable level geometry:
both are infinite-mass, never moved by forces, and produce identical contact
response for a dynamic body. The one difference that matters: **swept CCD does
run against static bodies**. The gun's own shipped Continuous (swept) CCD now
engages against every ground, repositioning the gun at the exact first contact
point of each 0.02 s step — no tunnelling, **at any speed**, with no speed cap
and no change to the physics timestep.

Nothing else changes:

- The gun's 18 rigidbodies are **byte-for-byte as shipped** (Dynamic +
  Continuous — no longer patched at all; v2's speculative flip is gone).
- `TimeManager.fixedDeltaTime` stays **0.02** (original 50 Hz physics).
- The 93 already-static grounds are untouched (they never blocked the sweep).
- Script-moved objects (`Creator`, `Remover`, `banderin` — kinematic bodies
  that the game moves in code) are **not** touched; switching them to static
  would break `MovePosition`-based movement.
- `BoxAmmo` (static pickup), casings, menu guns — untouched.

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
   decompresses **only the two 128 KB LZ4 blocks** that contain the 80 ground
   `Rigidbody2D` components — 73 prefab templates in `sharedassets2.assets`
   (the templates the platform spawner instantiates) and 7 pre-placed scene
   instances in `level2`. The ~600 MB asset stream is never inflated.
4. At 80 known exact offsets it verifies the **48-byte signature** of each
   ground rigidbody (body type + simulated flag + mass + drag + gravity scale
   + material + interpolate + sleeping mode + collision detection — every
   signature byte except the body type itself, which is checked separately:
   1 = patchable, 2 = already patched) and flips one int32 per ground:
   `m_BodyType` `01` → `02`. 80 bytes change in total.
5. It re-serialises the bundle (the two touched blocks re-stored uncompressed,
   all other 4,620 blocks byte-identical) and rebuilds the container. Patching
   takes ~80 ms and adds ~226 KB of download size.

All 73 prefab grounds share one 48-byte signature and all 7 scene grounds
share another (verified), so the embedded patch data is compact: two hex
suffixes plus the byte offset of each ground.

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

- `gunspin-tunnel-fix.js` — **the tunnel fix, v3** (patches the 80 kinematic
  ground rigidbodies to Static at load time; the guns are no longer patched).
- `gunspin-lite.js` — **lite mode** for low-RAM devices: DPR clamp + canvas
  cap for RAM savings, frame loop left uncapped for maximum fps.
- `index.html` — loads `gunspin-tunnel-fix.js` after `UnityLoader.js`, loads
  `gunspin-lite.js` before `UnityLoader.instantiate(...)`; documentation
  comment updated. No other behaviour change.
- `PATCH_NOTES.md` — this file.
- `GunSpin WebGL FinalVersion.data.unityweb`,
  `GunSpin WebGL FinalVersion.wasm.code.unityweb`,
  `GunSpin WebGL FinalVersion.wasm.framework.unityweb`, `UnityLoader.js`,
  `game.json` — **byte-identical to the upstream build** (the fix is applied
  at load time to the in-memory copy; the files on disk are never modified).

## How v3 was verified

1. **Byte-level (Node)** — ran the exact script that ships in the repo against
   the original repo data file: patch produced in ~80 ms, input not mutated,
   size delta exactly +231,474 bytes (two uncompressed blocks + uncompressed
   blocksInfo), re-patching the patched file is a no-op, non-data files (wasm,
   framework) pass through untouched.
2. **Structural (UnityPy)** — loaded the script's output and read every object
   back:
   - all 173 grounds (`suelo*`, `medio*`, `fondo*`): `m_BodyType = 2` (Static);
   - exactly 80 bytes differ from the original build, in exactly 2 blocks —
     all other container entries and all other blocks byte-identical;
   - all 18 gun rigidbodies: `m_BodyType = 0` (Dynamic),
     `m_CollisionDetection = 1` (Continuous, as shipped);
   - `Creator`/`Remover`/`banderin` still Kinematic (script-moved), `BoxAmmo`
     still Static, casings still Dynamic — untouched;
   - `TimeManager` untouched.
3. **Runtime boot (headless Chromium, WebGL)** — served the *original* repo
   build files plus the v3 fix script: console showed the fix installing and
   applying, then a clean boot (`Initialize engine version: 2019.2.2f1`), no
   data-file or decompression errors. The page was then reloaded to exercise
   the IndexedDB cache path — no errors there either.

> Not verified in-sandbox: extended gameplay to top speed (not feasible
> headlessly). Swept CCD against static bodies is Box2D's core time-of-impact
> guarantee — the exact mechanism Unity documents for fast-moving bodies — and
> unlike v1 it does not alter any timing the game's own per-step code depends
> on.

## Deploying a pre-patched data file instead (optional)

If you would rather bake the fix into the data file server-side and drop the
runtime script, run the repo script in Node against the data file, upload the
result as `gun-spin/GunSpin WebGL FinalVersion.data.unityweb`, and delete
`gunspin-tunnel-fix.js` + its `<script>` line in `index.html`. The script's
idempotence check makes both deployment styles compatible.

## Reverting

The v3 patch changes exactly 80 bytes inside the in-memory data file and
nothing else. Deleting the `<script src="gunspin-tunnel-fix.js"></script>`
line from `index.html` restores the stock game completely; deleting the
`<script src="gunspin-lite.js"></script>` line additionally restores full
resolution and frame rate.
