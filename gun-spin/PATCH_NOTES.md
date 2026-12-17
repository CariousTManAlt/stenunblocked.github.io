# Gun Spin — high-speed "ground drops out" fix

## What was wrong

Gun Spin is a 2D-physics game built with **Unity 2019.2.2f1**. The build shipped
with the Unity default `TimeManager.fixedDeltaTime = 0.02 s` (50 Hz physics).

Once the gun spins up and bounces a few times, the player rigidbody reaches very
high velocity. In a single 0.02 s physics step the body travels far enough to
pass completely through the ground collider (**tunnelling**). Once below the
ground it keeps falling forever — the *"the ground just dropped out from under
me"* symptom that happens specifically at high speeds.

## The fix

`TimeManager.fixedDeltaTime` changed from `0.02` to `0.005` s:

| field | before | after |
| --- | --- | --- |
| `fixedDeltaTime` (Fixed_Timestep) | `0.020` (50 Hz) | `0.005` (200 Hz) |
| `maximumDeltaTime` (Maximum_Allowed_Timestep) | `0.100` | `0.100` (unchanged) |
| `timeScale` | `1.0` | `1.0` (unchanged) |
| `Maximum_Particle_Timestep` | `0.03` | `0.03` (unchanged) |

Each physics step now moves the body at most **1/4 as far**, so the velocity
that causes tunnelling is roughly **4× higher**. `maximumDeltaTime` was
deliberately left at `0.1`: it caps catch-up to ≤ 20 fixed steps per frame and
stops the engine from swallowing a huge time delta on a frame hitch, which
would otherwise re-introduce tunnelling.

## How it is delivered: `gunspin-tunnel-fix.js` (runtime patch)

The real fix lives in a 31 MB compiled Unity data file, which is awkward to
push through the GitHub web UI / API (25 MB limit) — so instead the repo ships
**`gunspin-tunnel-fix.js`**, which applies the same patch **in the browser at
load time**:

1. `index.html` loads it right after `UnityLoader.js` and before
   `UnityLoader.instantiate(...)`.
2. It wraps `UnityLoader.Compression.decompress` — the one function every
   downloaded build file passes through (including files replayed from
   UnityLoader's IndexedDB cache, so returning visitors are covered too).
3. When it sees the game's `UnityWebData1.0` data container it extracts the
   `data.unity3d` UnityFS bundle, decompresses only the blocks covering
   `globalgamemanagers` (~128 KB — the 605 MB asset stream is never fully
   inflated), finds the unique TimeManager byte signature
   `<0.02f, 0.1f, 1.0f, 0.03f>`, and flips one byte so the float reads
   `0.005`. Only that byte changes; every other block stays byte-identical
   (the touched block is re-stored uncompressed, which Unity supports).
4. It re-serialises the bundle and container and hands the patched bytes to
   the engine. Patching takes ~30 ms.

The script is **fail-safe and idempotent**: it verifies the exact build
signature (container, bundle header, block layout, unique pattern occurrence)
before touching anything; on any surprise it serves the original bytes
unchanged, so the worst case is the game running exactly as before, unfixed.
If the server-side data file is ever replaced with an already-patched build,
the script detects that and does nothing.

## What was changed in this folder

- `gunspin-tunnel-fix.js` — **new**, the runtime patch (this is the fix).
- `index.html` — loads the fix script between `UnityLoader.js` and
  `UnityLoader.instantiate(...)`; documentation comment added. No other
  behaviour change.
- `PATCH_NOTES.md` — this file.
- `GunSpin WebGL FinalVersion.data.unityweb` — an **optional, pre-patched**
  server-side build of the data file (fixedDeltaTime already 0.005 inside).
  It is NOT required: with the runtime fix in place the repo's original data
  file works. It is provided so you can, if you prefer, replace the repo's
  data file via `git push` from a local checkout and delete the fix script —
  the fix is already baked in, and the runtime patch would then no-op.
- `GunSpin WebGL FinalVersion.wasm.code.unityweb`,
  `GunSpin WebGL FinalVersion.wasm.framework.unityweb`, `UnityLoader.js`,
  `game.json` — byte-identical to the upstream build (unchanged).

## How it was verified

1. **Byte-level (Node)** — ran the exact script that ships in the repo against
   the original repo data file: patch produced in 29 ms, input not mutated,
   re-patching the patched file is a no-op, non-data files pass through
   untouched.
2. **Structural (UnityPy)** — loaded the script's output data file with
   UnityPy and read the TimeManager back: `fixedDeltaTime = 0.005`,
   `maximumDeltaTime = 0.1`, `timeScale = 1.0`, `maxParticleDT = 0.03`.
   All other embedded files byte-identical to upstream.
3. **Runtime boot (headless Chromium, WebGL 2.0)** — served the *original*
   repo build files plus only the fix script: console showed the fix
   installing and applying, then a clean boot (`Loading player data from
   data.unity3d` → `Initialize engine version: 2019.2.2f1` → `Creating WebGL
   2.0 context` → `Input Manager initialize`), no data-file or decompression
   errors, and a rendered (non-blank) game menu.
4. **Returning visitor (IndexedDB cache path)** — reloaded the page; the data
   file was "revalidated and served from the indexedDB cache" and the fix
   still applied on the cached bytes.

> Not verified in-sandbox: extended high-speed gameplay to top speed (not
> feasible headlessly). The change itself is the standard, deterministic Unity
> physics-step refinement: a smaller `fixedDeltaTime` strictly reduces
> per-step displacement and therefore strictly raises the tunnelling
> threshold.

## Deploying the optional pre-patched data file instead

If you would rather bake the fix into the data file server-side and drop the
runtime script, from a local checkout of this repo:

```bash
cp "GunSpin WebGL FinalVersion.data.unityweb" <repo>/gun-spin/
git add gun-spin
git commit -m "gun-spin: fix high-speed ground tunnelling (fixedDeltaTime 0.02 -> 0.005)"
git push
```

(Or keep both — the runtime script detects the already-patched build and
no-ops.)

## Tuning the value

If, on a low-end machine, the game feels sluggish (4× physics work per frame)
or the gun *spin itself* feels too fast (some gameplay scripts apply torque
per-FixedUpdate-step rather than per-second), back the value off. Edit the
`TM_PATTERN` / `PATCH_BYTE` constants at the top of `gunspin-tunnel-fix.js`:

- `0.020` — original (tunnels at high speed).
- `0.010` (byte `0x3C`) — 2× finer; safer for weak CPUs; still a meaningful
  improvement; spin feel only 2× off the original.
- `0.005` (byte `0x3B`) — **this build**; 4× finer; robust anti-tunnel for
  fast spin.
- `0.0025` (byte `0x3A`) — 8× finer; maximum anti-tunnel; only if `0.005`
  still tunnels on your rig and CPU budget allows.

The float encodings: `0.02f` = `0x3CA3D70A`, `0.01f` = `0x3C23D70A`,
`0.005f` = `0x3BA3D70A`, `0.0025f` = `0x3B23D70A` — for these values only the
byte the script flips (`PATCH_BYTE`) differs.
