# Coconut Cove — contracts for changes

Rules that keep the island correct and fast. Most of these fail *silently*
when violated — a stale shadow, a frozen animal, a different island from the
same seed — never an error. Each rule has a longer comment at the code site
it names. The measured analysis behind the performance rules is PR #22.

## Setting (applies to every species and landmark)

- The cove sits off coastal New Guinea and its islands, in the tropical
  western Pacific: a small limestone-and-sand island inside an active
  volcanic arc, near enough the equator that tropical cyclones never form
  (which is why the weather roster tops out at thunderstorms). Every new
  animal or plant must be native to those seas and shores — check the real
  range before building the asset. `NATIVES.md` keeps the short list of
  natives to build next and, below it, a zone-by-zone survey of everything
  range-checked as living on these islands (with the checked-and-failed
  list, so the same wrong animal is not proposed twice);
  `src/creatures/frog.js` shows the pattern of anchoring an asset to a real
  species.
- Deliberate exceptions, kept on purpose — do not "fix" them: the olm in
  the cave pool (a mythic touch; the real animal is European), the
  glowworms (Australia/New Zealand), the yellow tang (mid-Pacific) and the
  kapok (Neotropical, but planted across the tropics for centuries).

## Seed stability (applies to everything in src/world/)

- Never change how many times, or in what order, `rand()` is drawn from a
  seeded stream: no new/removed loop bounds around a `rand()` call, no
  reordered placement loops, no caching of `islandHeight`/`biomeAt` that is
  not bit-identical (placement loops accept/reject on exact values, and one
  flipped rejection regrows a different island).
- Splitting or bucketing OUTPUT (meshes, buffers) from coordinates that are
  already drawn is always safe — that is how the reef/palms/grass are split.
- The deep garden draws from `subSeed('reefDeep')` and its fauna from
  `subSeed('sealife2')`; it lives in `reef.deep`, never in `reef.clusters` —
  pushing it into the cluster list steals the moray's den to the drop-off,
  breaks the audit's shallow depth gate and teleports `__beach.dive(n)` past
  the swim fence (see the comment at the deep-garden block in reef.js).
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

- `dt` is world time, not wall-clock: the speed dial multiplies it (1x, 2x
  or 4x). Never treat `dt` or `t` as real seconds, and never read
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

## The cave (island.js `reseedCave` + cave.js + player.js)

The cave is the only place on the island where the ground is not a function of
(x, z), and every rule here exists because of that.

- **Two owners, one shape.** `islandHeight` carves the ground onto the cave's
  floor (so the floor is real terrain: it collides, bakes, paints, and keeps
  props out for free); cave.js draws the shell over it — ceiling and walls
  underneath, the untouched hill (`islandHeightRaw`) on top. Where the hill
  drops below the arch the void is open to the SKY, and the shell CULLS its
  cells there (`open` in buildShell) instead of clamping them into a closed
  2cm lid at the height of a hill that is not there any more — the lid is what
  once made every mouth an invisible wall you walked through. That cull
  boundary IS the mouth and the aven's oculus, and the rim strip (a bulged
  face, welded per lattice point so staircase corners stay watertight) is the
  visible brow that seals the cut.
- **Two grounds.** Over a cave there are two: use `standHeight(x, z, feetY)`,
  never `islandHeight`, for anything a person or animal stands on. The split is
  the midpoint between ceiling and roof (`CAVE_LAYERED`), never the ceiling
  itself — at the walls the arch closes onto the floor, and a floor-walker
  there would read as being above the ceiling and get snapped onto the hill.
- **The walls are `caveFits`, the roof is `caveCeil`.** Both go through the
  player's `tryMove` and jump clamp. `caveFits` must never be able to *only*
  say no: if the spot you are already in fails it, the rule switches off until
  you are out (`boxedIn` in player.js). Nothing on this island may be a place
  you cannot walk out of.
- **The terrain leaves a hole.** `caveSkipsTerrain` drops every terrain cell
  touching the carve. The carve's own wall climbs 30m inside one 1.5m cell, and
  the terrain drew it as bright sawtooth spikes facing into the cave; no amount
  of tracing it with the shell is reliable, because the two meshes fold their
  cells differently. The shell's 3.6m lap (`SEAM`) is what fills the hole —
  keep it wider than a terrain cell.
- **Floors blend, ceilings max.** `caveAt` takes a weighted MEAN of the
  segments' floors, because picking the nearest is discontinuous and the spine
  has a deliberate kink at the mouth: a hard switch there put a 1.5m step
  across the cave's own doorway. The ceiling is a max of domes, which is
  continuous already.
- **The cave and the footpath keep apart.** The cave is placed before the
  trails and keeps `PEAK_KEEP` clear of the primary peak (the summit shelf is
  immovable ground and the switchback ladder is right below it); the summit
  track is then routed AROUND the cave's bounding disc — every point pushed
  onto the circle, every chord that dips inside replaced by an arc. Nudging
  crossing points aside does not work: two points on opposite sides of a
  corridor still have a corridor between them.
- **Nothing under a ceiling goes anywhere without `roofed()`.** The plan reaches
  out past the arch and up through the aven, where the void is open to the sky;
  a stalactite placed there hangs in mid-air off the cliff.
- **The cave's dark is baked, not lit.** Every cave surface carries an `aDark`
  vertex attribute the material reads. Adding a light would recompile every
  material on the island — local light goes through the material's slots:
  `uCaveGlow` (the glowworms) and `uWarm[2]` (the hearth, and the brand you
  carry; torch.js writes slot 1 every frame, zero included).
  `darkness()` also bakes the drip-line shadow (anything under real rock
  starts a third of the way dark, since the sky ambient cannot be occluded)
  and `dayTint` pulls sunlit cave rock toward the hillside's tone — without
  it the pale limestone reads as snow on the apron.
- **The cave rock samples TRIPLANAR, in world space.** Its uv attributes are
  ignored (they must still exist or three complains); a planar (x, z) uv
  smears into streaks on every wall, which is exactly where a cave is looked
  at. Tile is 3.2m across all three maps (albedo, normal, roughness).
- **The shell's lattice pitch must divide 1.5** (the terrain's fine grid), or
  its bottom sheet cannot reproduce the drawn terrain surface it has to hide.
- **The cave rock is `DoubleSide`, and that is load-bearing.** The shell's
  underside is a height field: where it climbs a wall it turns near-vertical,
  and a downward normal on a vertical surface points out of the cave.
- Prove a change: `__beach.auditMany([...])` clean AND the cave still walkable
  end to end. `__beach.cave()`, `caveRoom`, `stand`, `caveFits` and
  `__beach.caveview('outside'|'mouth'|'deep'|'aven'|'roof')` are the hooks.
  Note that `__beach.reseed` refuses while `building` — wait for the loading
  screen's `done` class before sweeping seeds, or you will measure the boot
  island and believe it.

## Fire (flame.js, campfire.js, torch.js, the cave's hearth)

- Every flame on the island is `flameRig()` from flame.js: the campfires,
  the hearth and the carried brand share one flame program and one ember
  program (size rides `uScale`), so a new fire never compiles a shader. The
  rig draws; the caller owns what makes it a fire (`k`, where it stands, the
  rain). Embers and smoke are WORLD-space objects — never parent them to
  something that moves.
- No fire gets a `PointLight` but the two campfires: a third recompiles
  every material (lightning.js keeps its lamp in the scene for the same
  reason). The hearth lights the cave through `uWarm` only. The brand lights
  the cave rock through `uWarm` and everything else with a BORROWED lamp: it
  takes the point light of whichever campfire is farthest from the player
  (`fire.lend()` / `reclaim()`), always 40m+ away and past its own reach, and
  hands it across at the midpoint. Never give the brand a light of its own.
- The brand is session-lifetime (built in `boot()`, like the weather), reads
  the island through a getter, draws no seeded `rand()`, and is dropped in
  `disposeWorld()`. Its whole state is `heat`; every quench is a rule on heat
  (rain only under open sky via `caveCeil`, spray in the swash sheet, water
  past the knee, the hammock). Fires expose `{ pos, fireK(), where }` and the
  hearth adds `lit()`/`light()`; the audio's fire list and the brand's reach
  test take them all as one shape.

## Frogs (frogs.js)

- Placement draws only from `subSeed('frogs')` at build; everything at
  runtime rolls `Math.random()`, so the update is gate-legal and can never
  disturb another system's seeded draws.
- Call SCHEDULING runs at any distance — the chorus reaches further than the
  meshes — while pose work stops past `FAR`. Every frog hushes inside
  `CALL_HUSH` of the player: the chorus falling silent as you walk up is the
  intended experience, not a bug to fix.
- The floating crab-eater rides at pond level minus 2mm with its nose
  pitched up. Any deeper and the pond sheet blends it away to nothing.
- A tree frog never leaves its reed: shyness is theta around the stem (the
  gecko's trick at a hundredth the size), and the perch stem is deliberately
  NOT windified — a frog cannot ride a vertex-shader sway, and a stem with a
  frog's weight on it is stilled anyway.

## Bats (bats.js)

- The roost IS the cave: `caveInfo().roost` gives the anchors, and the colony
  hangs from the low ceiling near them (a low ceiling on purpose — it is the
  only way the roost is something you can walk up to).
- Bats never fly through rock. Every trip in or out walks `path`, the cave's
  own spine at mid-height, one station at a time. Only the `out` state consults
  the ground.
- Three envelopes decide how much of the colony is up — the hour
  (`envelope(tod)`), the fright (`panic`), and the debug burst (`forceT`) — and
  the largest wins. Duty is per-bat against its own threshold, so every
  transition is a stream and never a switch.
- A settle has a timer as well as a target (`settleT`): a bat that has been
  trying for four seconds is put on its hook, because a colony that never lands
  is a colony that never sleeps.

## The field journal (src/journal/)

- One page per SPECIES, keyed by registry id (`entries.js`), in the
  /components rail's habitat order. A new animal needs its registry entry
  (that is where the plate is drawn from), a page with real facts of the
  real animal, and a spotter (`spots.js`) that walks its live positions.
  A build that carries furniture (the tree frog's reed) names it in the
  page's `plateSkip`, so the plate frames the animal and the furniture runs
  off the edge; hidden helper meshes are already left out.
  The spotter reads what the brains already expose (lists, `pos()`, named
  meshes and instance matrices); it never asks a brain to change, and it
  draws no seeded `rand()`, so it is gate-legal and runs at 5Hz on the
  world clock. A renamed group or a brain that stops exposing its list
  fails SILENTLY (the animal can no longer be found): `__beach.journal
  .survey()` lists every spot's nearest distance and is the check.
- Plates are drawn on demand, only while the book is open (the player is
  parked, so the frame it costs cannot be felt), from a dynamic import of
  the viewer registry. Never import the registry statically into main.js,
  and never draw plates at boot or mid-game.
- The record lives in localStorage (`cove-journal-v1`) and follows the
  player across islands. A page is `new` until it has been turned to AND
  the book closed; the red dot on the J button reads that state. Anything
  that unlocks a page must go through `onSeen` so the toast bundling, the
  stamp and the dot stay in step.
- The book follows the guide/atlas contract: refuses while `building`,
  asleep or over a note; parks the player, releases pointer lock, owns the
  keyboard while open, hands the mouse back on close.

## Mesh structure

- Never merge a scattered family into one island-spanning mesh: its
  bounding sphere never leaves the frustum and it draws from everywhere,
  main pass and shadow pass alike. Bucket instead, from already-drawn
  coordinates: reef 24m cells, palms 48m, grass/wrack 60m, reeds per pond.
  Share the material across buckets so no new programs compile.
- While the eye is submerged the reef's buckets sleep past 90m of the
  player (`bucketMeshes` in reef.js): the sea fog (density ≥0.047) proves
  nothing culled could be seen. The cull only runs underwater — from the
  cliff tops the shallows read through clear water, so no such cull is
  legal above the surface. New reef kinds ride it for free; a new
  UNDERWATER family outside reef.group needs its own, or it pays full
  rasterization for gardens the fog already ate.
- Build index buffers as preallocated typed arrays sized up front, matching
  `setIndex`'s Uint16/Uint32 rule (see `MeshData` in palms.js and
  `chunkGeometry` in island.js).

## Style

- User-facing strings use interpuncts or plain words, never em dashes.
