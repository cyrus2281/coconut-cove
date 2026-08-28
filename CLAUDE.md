# Coconut Cove — contracts for changes

Rules that keep the island correct and fast. Most of these fail *silently*
when violated — a stale shadow, a frozen animal, a different island from the
same seed — never an error. Each rule has a longer comment at the code site
it names. The measured analysis behind the performance rules is PR #22.

## Seed stability (applies to everything in src/world/)

- Never change how many times, or in what order, `rand()` is drawn from a
  seeded stream: no new/removed loop bounds around a `rand()` call, no
  reordered placement loops, no caching of `islandHeight`/`biomeAt` that is
  not bit-identical (placement loops accept/reject on exact values, and one
  flipped rejection regrows a different island).
- Splitting or bucketing OUTPUT (meshes, buffers) from coordinates that are
  already drawn is always safe — that is how the reef/palms/grass are split.
- Prove it: `__beach.auditMany([2281, 7, 424242])` must stay deterministic
  with zero fails, and hashing geometry/instance buffers per scene group
  before/after must match for untouched families.

## Startup (main.js boot)

- New world builders go inside a `worldPhases()` phase — never at module
  scope and never inline in `boot()`. Module-scope build work reintroduces
  the title-screen freeze the "seeding the world…" screen removed.
- Expensive one-time work (big buffers, canvases, shader-heavy objects)
  belongs behind the loading screen (a phase, or `warmShaders()`), not on
  first use mid-game.
- UI/handlers that touch `world` must check the `building` flag: the island
  is half-grown during boot and during an R regrow.
- `bakeMapsGen` is a generator both callers drain; keep its row order.

## World speed (main.js frame loop)

- `dt` is world time, not wall-clock: the speed dial multiplies it (1x/1.5x/
  2x/4x). Never treat `dt` or `t` as real seconds, and never read
  `performance.now()` inside a world update — a system that mixes the two
  runs at two different speeds at once.
- The dial buys a frame MORE ticks, never bigger ones: `MAX_STEP` (0.05) is
  the ceiling every explicit integrator (player collision, falling nuts, the
  swash) is written against. Anything new that integrates position must be
  safe at a full 0.05 step, and anything per-FRAME (fps, real-time UI, the
  mix) belongs in the rAF callback, not in `stepFrame`.
- Audio is the one deliberate exception: `audio.update()` takes `tAudio`,
  which counts real seconds, because its control-rate throttle and its LFO
  beds belong to the ear. World-fired one-shots still ride the world clock.

## Shadows (main.js + sky.js)

- `renderer.shadowMap.autoUpdate` is off; `shadowSceneMoved()` decides when
  the map refreshes. A new mesh family that both CASTS shadows and MOVES
  must be registered in `rebuildShadowTrackers()` (group roots for things
  that move their position; anchored `instanceMatrix` entries for things
  that animate in place). Unregistered movers get ~15Hz-stale shadows.
- Groups frozen by `freezeStatic()` (terrain, forest, scatter, palms, pond,
  ocean, the reef's instanced gardens) have `matrixAutoUpdate = false`. To
  move one of their objects at runtime, re-enable its `matrixAutoUpdate` or
  keep it out of the freeze list.

## Simulation gating (sealife.js, fish.js, coconuts.js, campfire.js)

- Only gate/throttle an update body that draws NO seeded `rand()` (the rays
  and swim turtles draw seeded randoms — they stay ungated on purpose).
- Gated systems bank skipped dt (capped) and hand it over on wake so motion
  is identical in aggregate; follow the `gate()` pattern in sealife.js.
- A settled coconut sleeps (`nut.rest`); waking conditions are the player
  inside kick range or the swash reaching `nut.restG - tide`. New forces on
  nuts need a matching wake condition.

## Textures (core/textures.js)

- Factories behind `shared()` (bark, fig bark, husk, foam, water normals,
  caustics, clouds) return ONE session-lifetime instance, marked
  `userData.shared`. Never mutate `repeat`/`offset`/`rotation`/`wrap` on
  them — paint your own copy instead.
- Every disposal sweep must skip `userData.shared` textures (`disposeDeep`
  in main.js and the bottle's despawn already do); a sweep that doesn't
  strips the bark off the next island.

## Mesh structure

- Never merge a scattered family into one island-spanning mesh: its
  bounding sphere never leaves the frustum and it draws from everywhere,
  main pass and shadow pass alike. Bucket instead, from already-drawn
  coordinates: reef 24m cells, palms 48m, grass/wrack 60m, reeds per pond.
  Share the material across buckets so no new programs compile.
- Build index buffers as preallocated typed arrays sized up front, matching
  `setIndex`'s Uint16/Uint32 rule (see `MeshData` in palms.js and
  `chunkGeometry` in island.js).

## Style

- User-facing strings use interpuncts or plain words, never em dashes.
