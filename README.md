# 🌴 Coconut Cove

A tropical island you can walk around in the browser — **100% procedurally
generated**, no downloaded assets. Built with [Three.js](https://threejs.org)
and Vite. Sandy coves give way to a dense jungle interior, rolling hills,
sea-cliff headlands and real mountains, with a ~1 km seeded footpath
switchbacking to a summit campsite.

The cove has a real place in the world: the warm seas off **coastal New
Guinea and its islands**. Everything that swims, flies or scuttles here is
native to the tropical western Pacific — the reef fish and the coconut crab,
the frogs (the code's own field guide points at New Guinea), the strand
forest, down to the active stratovolcano smoking on the horizon (the cove
sits in an island arc) and the near-equatorial weather that squalls and
thunders but never spins up a cyclone. [`NATIVES.md`](NATIVES.md) keeps the
short list of natives to grow next, and under it a zone-by-zone survey of
everything that really lives on and around these islands.

Created by [Cyrus Mobini](https://github.com/cyrus2281) ·
[github.com/cyrus2281/coconut-cove](https://github.com/cyrus2281/coconut-cove)

![Coconut Cove](https://img.shields.io/badge/three.js-r180-049EF4?style=flat-square) ![vite](https://img.shields.io/badge/vite-6-646CFF?style=flat-square)

## Run it

```bash
npm install
npm run dev
```

Open <http://localhost:5173>, click **walk the beach**. The title screen
carries the four you need to get going (`W A S D`, mouse, `shift`, `H`);
`H` or the `?` button top-right opens the full guide below.

Every island is grown from a seed — shoreline, palms, surge zones, reefs,
**and the moment you arrive**: the time of day, the night of the lunar month,
the tide that goes with both, and the weather (some islands greet you
mid-squall). The title screen shows
the current one (`island #2281`, a curated golden afternoon, by default).
Hit the ⟳ button (or `R`) to regrow a brand-new island live, or pin a
favorite with `http://localhost:5173/?seed=12345`.

| Input | Action |
| --- | --- |
| `W A S D` / arrows | walk · swim (wade past chest depth and the water takes you) |
| mouse | look (pointer lock, click-drag fallback) — underwater, you swim where you look |
| `Shift` | run · swim faster |
| `Space` | jump · float up · let go of the rope swing |
| `C` | sink down / dive |
| `E` | read a stranded message bottle · lie back in the hammock, again to sleep · sit on the fig's rope swing (any move key gets you up) |
| `Enter` | with a note open: sail to the island that wrote it |
| `W` / `S` | on the swing: lean forward / back to pump the arc up |
| `B` | hold on dry sand to build a sandcastle (~6 s, three passes) |
| `R` | grow a brand-new island (same as the ⟳ button, seed lands in the URL) |
| `Tab` | unfold the island map, a hand-drawn parchment survey of this island (same as the map button bottom-right; `Tab` or `esc` folds it away) |
| `J` | **field journal**: a paper notebook of every animal you have met, one page per species, each with an ink sketch drawn from its own mesh, its name and three true facts (same as the 📓 button bottom-right; arrows or a drag turn the pages, a name in the contents jumps, the red ribbon or `C` brings you back to the contents, `esc` or `J` closes it) |
| `P` | **postcard**: compose the view into a framed PNG and download it (same as the 📷 button top-right) |
| `<` `>` | world speed: `1×` `2×` `4×`, each rung halving the day (same as the ⏩ pill top-middle, which cycles on click). It multiplies the world's clock, so everything quickens together and in step: the sun and the tide, the weather, the animals, a coconut mid-fall, your own stride. `<` and `>` stop at the ends; the pill wraps |
| `M` | toggle ocean sound |
| `H` | open the full controls guide (same as the `?` button top-right; `esc` closes it) |
| touch | 📱 on-screen joystick + JUMP, drag the world to look (auto-enables on first touch). The stick is a throttle, not a switch: its reach off centre is your gait, from a stroll near the middle to a flat sprint with the knob against the rim (the ring lights up when it gets there). Contextual thumb buttons appear for the message bottle, the hammock, the rope swing and building a sandcastle (press and hold that one). On the swing, JUMP's slot becomes **LET GO** and the stick is your lean. The map button bottom-right unfolds the island map (tap the dim, or the pill, to fold it away); the 📓 button beside it opens the field journal (swipe to turn, tap a name in the contents to jump); the 📷 button top-right takes a postcard and the 🔈 button beside it toggles the sound; the ⏩ pill top-middle cycles the world speed |

## What's inside

Everything is generated at startup from seeded noise — geometry, textures
(painted on `<canvas>`), and audio (Web Audio filtered-noise surf):

- **Island** — one analytic height field (lobed ~250 m shoreline, sandy
  beach aprons, rolling hills, 2-3 seeded mountains with a flat summit
  shelf, sea-cliff coast arcs, turquoise shelf, drop-off) shared by the
  chunked terrain mesh, the player physics, prop placement, and baked
  height + biome maps the water and ground shaders read.
- **Forest** — ~2100 instanced plants: kapok giants and pagoda-tiered
  tropical almonds over banana clumps, tree ferns and big-leaf shrubs,
  placed by biome with seeded clearings; the understory melts away with
  distance so phones stay afloat.
- **Trail** — a seeded, grade-relaxed footpath (≤16° profile) from the
  spawn beach through the forest, past the pond, up onto a clifftop
  lookout and switchbacking to the summit, carved into the terrain and
  painted as a dirt ribbon. Every island's route is audited walkable
  (`__beach.audit()`).
- **Mountains & slopes** — climbing slows past 20° and stalls past 50°;
  near-vertical ground sheds you downhill, so cliffs are real barriers
  and the trail is the way up.
- **Ocean** — custom shader: 4 Gerstner swell components that flatten in the
  shallows, depth-based turquoise→navy color, shoreline foam collar, rolling
  wave-front foam, rare whitecaps, sun glitter, analytic sky reflection,
  aerial haze.
- **Sand** — grain-speckle albedo + micro normal map, macro tone variation,
  animated wet swash line synced to the water, glinting grains, and fake
  caustics dancing on the submerged shelf.
- **Palms** — every tree grown from a seed: curved ring-scarred trunk, ~15
  fronds with **individually modeled leaflets**, coconut clusters, dead
  hanging fronds, fallen nuts. Vertex-attribute wind sway. The whole grove is
  3 draw calls.
- **Beach dressing** — instanced sea shells (spiral whelks, augers, scallops,
  clams), starfish, a pebble/shell-hash drift line, weathered boulders,
  driftwood, dune grass, seaweed wrack, and pandanus (screw pines) standing
  on their prop-root tepees where the sand thins into scrub: every tree
  seeded, ring-scarred trunks, spiral rosettes of saw-edged strap leaves
  over a dead-leaf skirt, key-fruit balls on the female trees.
- **Footprints** — walking stamps alternating bare feet (instanced decals
  with pressed-sole normal maps). They fade out over ~90 s, melt fast near
  the waterline, and get washed away when a wave rolls over them.
- **Surge zones** — two stretches of coast get long-period swash bores that
  rush a few feet up the beach and drain back. One shared analytic run-up
  model drives the water surface, the bore foam, the wet-sand line, and
  footprint washout — no simulation state anywhere.
- **Wet & dry sand** — sand darkens hard where water has recently been,
  turns glossy, then dries back over ~35 s in a visible gradient, with
  fizzing foam residue left behind each retreating wave.
- **Tides** — the sea level breathes twice per day, and how far it breathes
  is the moon's business. Spring (king) tides at new and full moon swing
  ±1.15 m: low water bares wide, slow-drying flats and walks you out to the
  sandbar, high water drowns the cay outright and pushes the swash into the
  first row of dune grass. Neaps at the quarters barely move it at all
  (±0.18 m). One amplitude, one source of truth: the water surface, the
  wet-sand line, footprint washout, the crabs, the hermits' drift line and
  the cay channel all read the same number.
- **Offshore cay** — a bare sandbar islet past the shelf, ringed by its own
  swash: wade across the channel at low tide, watch it drown at high. On a
  spring tide there is no crown left to stand on.
- **Wave push** — standing in a surge, the bore physically carries you up
  the beach and the backwash tugs you back out. Jump to escape.
- **Day/night cycle** — a 12-minute day: golden afternoon, sunset palette,
  starfield + moonlit night (one light plays sun and moon), dawn. The
  ambient light is rebaked live from the sky as it changes.
- **Moon phases** — the moon keeps a calendar. An eight-day lunation (about
  an hour and a half of play) runs new → crescent → quarter → gibbous →
  full and back, and the disc shows it: a sunlit hemisphere evaluated per
  pixel, so the terminator is the true ellipse, waxing on the right and
  waning on the left, with maria across the lit face and earthshine keeping
  the dark limb from going flat black. The phase is not decoration. Moonlight
  scales as the lit fraction squared, the way it really does, so a full moon
  is worth ten quarter moons: the night ambient lifts, the glitter path lies
  silver across the water and the faintest stars wash out of the sky. A new
  moon takes all of it away, and gives you the darkest sky, the deepest
  starfield and the brightest plankton of the month. Which night of the month
  you arrive on is the island seed's to decide.
- **Nights worth staying for** — bioluminescent plankton set the breaking
  surf glowing electric blue-green, trace the retreating swash line on the
  sand and hang as sparks in the water under a snorkel mask; shooting stars
  streak the dome; a masthead light rounds the horizon. All three glows are
  measured against the moon, not the clock: they are washed out under a full
  one and blaze at better than twice their strength on a moonless night, so
  the darkest week of the lunar month is the one worth swimming in.
- **Weather** — eight skies roll on a seeded forecast: clear trade-wind days
  most of all, but also fresh blows, gray lids, sea mists, drizzle, squalls,
  thunderstorms and sunshowers trailing a rainbow. When a squall builds the
  sky goes leaden, the sea grays and chops up, rain streaks lash the camera,
  and the whole island soaks dark and then dries back out. Palms thrash,
  audio pours.
- **Lightning** — thunderstorms throw forked bolts into the sea offshore:
  a jittered channel folded out of midpoint displacement, two to four
  branches peeling off its lower reaches, drawn as a screen-facing emissive
  ribbon (bright core, soft halo) with glow billboards at the impact, and
  restruck two or three times inside a fifth of a second. Each stroke lights
  the sky and the island **from the bolt's own bearing**, and the thunder
  arrives late at 343 m/s. It is never one bang, because the channel is
  kilometres long: the near end tears first as a shock front with the branch
  discharges sizzling around it, the rest keeps landing behind it in duller
  and duller sub-claps, and a random-walk rumble sags on underneath for five
  to eleven seconds, sinking toward 60 Hz. Two things carry the distance: an
  air lowpass, because the atmosphere eats treble far faster than bass, and a
  convolved sky that smears the whole strike off cloud and terrain. A strike
  in the shallows cracks almost on the flash; one two kilometres out is
  nothing but rumble, six seconds late, dimmed by the rain haze the whole
  way. Rarely, and never while you are standing up there, a bolt goes for the
  summit cairn instead: a skyline moment from down on the sand.
- **Rainbows** — when a shower pulls off the island and the sun gets under it,
  a bow rises opposite the sun, holds a minute or two and leaves with the
  drying ground. Not a decal: a shader that measures every pixel's angle from
  the anti-solar point, so the primary lands at 42° with red on the outside,
  and about one in four hangs the secondary at 51° with its colors reversed
  and Alexander's band, the strip of sky no light comes back from, dimmed
  between the two. The circle rides as far below the horizon as the sun rides
  above it, so bows are a morning and afternoon thing and never happen at
  noon. A low sun bows red, haze eats it, and terrain cuts it.
- **The volcano's restless nights** — five kilometres out a stratovolcano
  stands smoking on the horizon, its crater backlighting the base of its own
  column after dark. Roughly one night in five to eight it wakes up: the
  glow swells and pulses irregularly and the plume thickens, lit red from the
  vent. Then, fifteen seconds later, the sound gets here — sound crosses that
  water at 343 m/s, so the low sub-100 Hz swell of a pulse arrives long after
  the light of it has faded, quiet enough to feel rather than hear. Nothing
  points it out; connecting the two is yours to notice. The day after, ash
  drifts over the cove and burns that evening's sunset down into coppers,
  clearing again by the middle of the night. The island seed keeps the
  calendar, so a given seed always rumbles on the same nights.
- **Life & air** — greater crested terns that soar, glide down, land, hop
  about and flush (grating off indignantly) when you walk up; a Pacific reef
  heron, slate-grey and hunched on short greenish legs, that works the wet
  sand and the flats when the tide is out with a slow high-stepping wade,
  freezes, and strikes where the silversides are, resting on one leg through
  the high water and croaking off to the next beach if you close to a few
  metres; ghost crabs that scuttle
  sideways, dodge surges and stitch tiny wave-washed tracks; fish schools
  patrolling the shallows that scatter when you wade in; a green sea turtle
  that hauls out on random nights to dig a nest and slip away before dawn;
  a sloop forever rounding the island; drifting clouds.
- **The boil** — every pit she closes is remembered. Two or three days
  later, in the minutes around sunset, the sand over it slumps into a
  dimple and the clutch comes up: 30 to 60 hatchlings breaking out in
  pulses over a staggered minute, each wandering its own bearing down the
  fall line to the surf, stitching tracks the size of your thumbnail, then
  switching to the frenzy stroke at the waterline and swimming out until
  the shelf drops away. The terns hear it and come wheel over the nest,
  dropping into low passes and hauling back up out of them; the menace is
  real but every hatchling makes the water. It goes off whether or not you
  ever saw the nest dug, and the whole clutch is one instanced draw call
  that costs nothing at all on the days nothing is hatching.
- **The shy ones** — three animals that would rather you hadn't noticed them.
  A blue-violet **coconut crab** the size of a dinner plate dens in the
  closed canopy nearest the palm grove, patrolling on stilt legs and turning
  a hauled-home husk between both chelipeds; come within a few metres and it
  stops being a moving thing at all, until you leave. **Eclectus parrots** —
  two or three pairs, every pair an emerald cock and a scarlet,
  violet-breasted hen — hold one stand of kapok crowns and are mostly a deep
  resonant squawk out of the leaves; what you see of them is the crossing, a
  flash of scarlet and green over a gap and gone into the next crown. And a **gecko**
  baskes flattened on a shore boulder until you close to three metres, at
  which point it is simply on the far side of the rock, peeking back.
- **The mangrove monitor** — one per island, a metre of dark olive-black
  lizard finely peppered with cream ocelli and most of it keeled tail,
  burrowed where the strand forest meets a sandy shore. It works its beach
  in the deliberate swinging monitor walk, spine flexing, forked tongue out
  every second or two, stops to stand with its head up, and basks flat on the
  warm sand above the wrack. Close to nine metres and it freezes; keep
  coming and it turns and strides into the undergrowth and down its burrow,
  where it waits until you have gone. After dark it is in the burrow whatever
  you do.
- **The New Guinea ground boa** — one per island, denned in a hollow of leaf
  litter on the pond's bank where the frogs are: a short, wrist-thick,
  viper-built boa (brick red, orange-brown, grey or chocolate, a ragged
  zigzag of darker saddles down the back, a pale speckled belly, a dark
  streak behind each small slit-pupilled eye), coiled and half hidden by
  day, the pattern the only tell. After dark it shifts its ambush along the
  bank in a slow heavy crawl, tongue flicking, and settles nearest where the
  frogs are calling. Walk up and it freezes; closer and it swells and
  hisses; press it and it withdraws slowly into its reeds, head last. It
  never strikes and never hurries: the real animal is harmless
  (`__beach.boaview()` stands you off it).
- **The Bismarck ringed python** — one per island, denned in a heap of split
  coconut husks under the palms, at the most nut-littered patch of grove
  floor: a slender python a metre and a half to two metres long, glossy
  blue-black with a paler belly and a rainbow sheen wherever the light rakes
  its scales (the young are a different animal, bright orange ringed in
  black). By day it lies coiled in the pocket of the pile, a glimpse of coils
  between the husks and a head held up out of the middle. After dusk it works
  the grove floor and the forest edge in a slow lateral crawl, fallen nut to
  fallen nut, pausing over each with its tongue going, stopping now and then
  to raise its head and hold it still to test the air, and crawls home to
  coil before dawn. Walk up and it freezes; press it and it withdraws
  unhurriedly into the husks, the head going down last. It never strikes and
  never chases (`__beach.pythonview()` stands you off it).
- **Hermit crabs** — one to three of them live on the drift line, each
  wearing a real beach shell: the same spiral the scatter litters the wrack
  with, tinted from the same palette. They amble slowly, because they are
  carrying a house. Walk up and one tucks: legs, claws and eyes fold away,
  the shell drops, rocks itself still, and becomes a shell on a beach full
  of shells. The tell is that it gets up again once you step back. Wait long
  enough (or nudge the schedule from the console) and the sea washes a
  roomier shell up beside one. It goes over, circles the thing, knocks on
  it, tries the opening, backs off a pace, and then moves house in a
  hurried, bare-abdomen dash between the two. The shell it walked out of
  stays exactly where it dropped it, bedded in the sand, from then on just
  another shell on the beach.
- **Positional audio** — procedural surf panned to its beaches and louder at
  the waterline, wind that picks up on the dunes and in storms, palm rustle
  under the crowns, synthesized tern cries from where the terns actually
  are, eclectus parrots squawking out of the kapok canopy, a dolphin's blowhole chuff
  from out on the lane, rain overhead, thunder rolling in from whichever
  bearing the bolt struck on, and the volcano's sub-100 Hz rumble arriving
  from five kilometres off. No audio files.
- **The interior** — every island's heart holds a reed-ringed freshwater
  lagoon (wade in, watch it dimple in the rain), a huge buttress-rooted
  fig with a rideable rope swing, a shipwreck's ribs cresting a dune, and a
  walker's cairn on the summit. Two driftwood campfires burn — one on the dry sand a
  short walk down the arrival beach, one beside the cairn at the top of the
  climb — crackling, throwing embers downwind, beaten down to smoke by every
  squall. The one you stand at is the one you hear.
- **The rope swing** — the swing under the grandmother fig's low limb is a
  real one. Walk up, `E` to sit, and you *are* the pendulum: a damped swing
  on the rope's own pivot, pumped by leaning with it (`W`/`S`) and killed by
  leaning against it, so a few well-timed pumps take you from a scuff of the
  heels to a 4-metre arc through her leaves. The camera rides the arc and
  leans into the motion; the ropes stretch and the plank tips under your
  weight. `Space` lets go, and you leave on the tangent with exactly the
  speed you had built — let go high on the forward swing for the big flight,
  a second in the air, five metres up, before the ground arrives and you land
  or tumble. Any movement key steps you off once the arc has died down, and
  empty, the seat goes back to swaying on the wind.
- **Small joys** — butterflies over the day grass and fireflies over the
  night grass; loose coconuts you can punt down the beach and watch the
  surf strand back on the wet sand; a striped hammock between two palms
  (`E` to lie back and watch the fronds, clouds and shooting stars, `E`
  again to sleep: the screen fades out and you wake at midnight, or at
  sunrise if you turned in after dark).
- **The cave** — every island has one, and the footpath will take you to it.
  A defile cut into a rock face leads to an arch with moss and ferns on its
  lip, and behind that a corridor of pale limestone bores in and gently down.
  How far depends on the seed: a rock shelter you can see the back of from the
  mouth, a proper cave with a chamber at the end of it, or a cavern of sixty
  metres and more with two chambers, a still black pool, and a karst shaft in
  the roof that drops a column of daylight into the dark (walk over it up on
  the hill and you go in with the light). Inside: stalactites and the
  stalagmites growing under them, columns where a pair finally met, flowstone
  curtains down the walls, breakdown blocks off the roof, drips you can hear
  finding the pool, guano under the roost, and a cold ring of fire-blacked
  stones somebody left a long time ago. It gets darker the
  further in you go, and past a certain point the only light is the
  glowworms — colonies of them on the ceiling, each larva on its own silk
  line, dousing when you walk under and coming back up once you have gone by.
  Cave crickets sit on the damp rock and go off in every direction at once
  when you pass; a pale crab works the guano; and on the bigger caves a blind
  white olm drifts in the pool, flaring its red gills, sliding under the far
  bank if you crowd it.
- **Dusk bats** — the handoff between those two shifts. The colony of 20-40
  hangs from the low ceiling at the back of the cave, and at sunset it streams
  out of the mouth and hawks insects over the pond and the dune grass in fast,
  jinking flight, silhouetted against the afterglow. The colony thins as true
  night settles and everyone is back on their hooks long before dawn; once in
  a while you might half-hear a tiny chitter overhead.
  By day they are asleep, and they are the one thing on this island you can
  walk right up to. Get close enough in the dark and the whole roost goes off
  at once: they pour down the corridor and out of the arch in a roar of wings,
  ring the entrance in a loose panicked circuit that keeps clear of wherever
  you are, and will not settle until the cave has been left alone for a while.
  Then they file back down the corridor, one behind another, and hang up
  again.
- **Flying fox camp** — the other bat, and the opposite one in every way that
  shows. A colony of 15-30 great flying foxes (the largest bat alive, a New
  Guinea native) hangs by day in one big tropical almond crown deep in the
  forest, each shrouded in its own near-black wings with a fox's face poking
  out under a russet-gold collar. The camp fidgets: wings fanned in the
  midday heat, a scratch, a shuffle round on the feet, a squabble that
  ripples along the branch, the odd short flap to another twig. Around
  sunset they leave in a stream, a few at a time, and disperse over the
  forest to feed on the bananas and the other almonds, flying slow, straight
  and heavy on deep rowing wingbeats; through the night singles pass
  overhead against the sky and the moon, some come back and leave again,
  and before dawn everyone is home. Stand under the camp and you hear its
  harsh nasal chatter; stand under a passing one and you hear the wings.
- **Sandcastles** — hold `B` on dry sand above the run-up line and one grows
  a couple of steps in front of you over ~6 s in three passes: a packed
  mound, then a crenellated curtain wall with a gateway and a
  bucket-stamped keep, then corner towers
  and a scooped moat with a causeway. Then the sea takes it. Erosion reads
  the same analytic swash model as everything else: each time the run-up
  climbs over a castle's foot counts as one soaking, and four of them finish
  it (edges slump, walls collapse, a smoothed lump, gone), with a bore that
  swamps the whole thing costing two. Left high and dry it still crumbles,
  over about ten minutes. Three stand at a time; a fourth recycles the
  oldest. Walk off mid-build and it keeps what it has (look back at it and
  carry on); hold `B` on a finished one and you pat the crumble back off.
  Nothing is stored but a recipe and two numbers, how far built and how far
  gone, so one generator draws every state.
- **Snorkeling** — wade past chest depth and you're swimming: float at the
  surface riding the swell, look down and kick to dive. Below, the world
  changes — sea-water fog that darkens with depth, the sky visible only
  through a shimmering Snell's window overhead (mirror beyond it), hanging
  sun shafts, drifting plankton motes (some glow at night), your own exhaled
  bubbles wobbling up, and every sound muffled to a deep wash.
- **Coral reefs** — seeded gardens on the offshore shelf: boulder mounds
  crusted pink with coralline algae, brain corals wearing painted maze
  grooves, staghorn thickets, table corals, swaying gorgonian sea fans, tube
  sponges, flowering lettuce-coral rosettes, sprays of sea whips, anemones
  with glowing tentacle tips, urchins, starfish, kelp fringes, seagrass
  meadows — and giant clams that snap shut if you loom over them. The
  rosettes, whips and anemones are faintly bioluminescent: swim out after
  dark and the gardens breathe with light, brightest on plankton nights.
- **The deep garden** — follow the sea floor over the drop-off and a single
  grand garden climbs the wall itself, four times the size of anything on
  the shelf: a swaying strap-kelp forest with terraces of rosettes, whips
  and man-high gorgonians between open sand lanes, its own schools of fish,
  clownfish, a drift of moon jellies hanging over the canopy, and two giant
  clams bigger than any inshore. It sits inside the swim fence, on the
  whale shark's own cruising lane, and it is marked on the chart.
- **The drowned stones** — down the same drop-off, off on a bearing of
  their own, a small group of weathered carved figures stands on the deep
  sand where somebody set them long ago: five to nine of them in a loose
  ring or a procession, faces turned up to the light, some leaning, one or
  two toppled and half-buried, one perhaps missing the head that lies a
  stride away. The carving is invented and near-abstract (two arm ridges
  cupping a spiral, a brow shelf over hollow eyes, a slot of a mouth) and
  aged the way the reef ages everything: pink crust in patches, algae film
  in the hollows, sand drifted against the bases, the odd sponge or anemone
  riding a shoulder. They loom out of the sea fog as silhouettes first.
  Nothing announces them beyond a faint dashed ring on the chart and the
  odd line in a bottle; `__beach.sculptures()` takes you there.
- **Life below** — sergeant majors, blue tangs, yellow tangs, butterflyfish
  pairs, an emperor angelfish, parrotfish, a pair or trio of Moorish idols
  picking over one shallow garden with their long white dorsal pennants
  trailing past their black tails, clownfish that tuck into their
  anemones when you get close, a shimmering fusilier bait ball that parts
  around you, stingrays gliding over the meadows (they bury themselves in
  the sand to rest), cruising green sea turtles that rise to breathe,
  shy blacktip reef sharks patrolling the deeper water, moon jellies pulsing
  near the surface (they glow at night), and a giant moray gaping from its
  den. Over one of the gardens a line of four to six bigfin reef squid
  hangs a metre or two under the surface, all facing the same way: fin
  skirts rippling the whole length of their translucent olive-bronze
  mantles, big teal-shined eyes on you, slow colour pulses rolling down the
  line together. Swim inside a few metres and the whole line jets
  backwards in a burst, mantle-first, one or two leaving a puff of ink,
  then regroups further off and turns to watch you (`__beach.squidline()`
  hangs you off the line). A red lionfish hangs head-down under a table coral on a garden's
  skirt, sculling its banded pectoral fans, and cruises the sand at dusk; it
  is the one fish here that will not flee you: swim up and it turns to face
  you, flares its fans into a cape and raises its venomous dorsal spines,
  backing deeper under the ledge only if you press it. Everything swims —
  tails whip, wings ripple, flippers fly. And on the
  meadow sand, warty sea cucumbers doing gloriously little: creeping
  centimetres a minute, curling their feeding tentacles into the mouth one
  at a time, and slowly packing themselves shorter and fatter if you crowd
  one (leave it alone twenty seconds and it creaks back out). Seven-eleven
  crabs — cream shells stamped with the species' eleven oxblood spots —
  scuttle the gardens' sandy aprons and the deep garden's lanes, waving
  their claws as they go; swim in close and they throw both up and bolt
  sideways. On the open sand lanes between the gardens stand one to three
  colonies of spotted garden eels, thirty to eighty pencil-thin bodies each,
  white peppered with black under three big black blotches, every one
  leaning into the swell and bowing as it passes over; swim toward a colony
  and it sinks into the sand in a wave, nearest eels first, down to just the
  heads and then gone, and if you hold still it comes back up, far rows
  first (`__beach.eelgarden()` hangs you off one).
- **A reef octopus** — denned in the coral-garden boulders (arm tips and gold
  eyes by day, probing the rocks arm by arm at night), it freezes and matches
  whatever it sits on when you swim up looking; crowd it and it jets away on
  its siphon, or inks and slips into a crevice.
- **Banded sea kraits** — one or two yellow-lipped sea snakes, each with a
  home crevice between two stones on a coral garden's skirt: bluish-grey,
  black-banded nose to tail, a cream belly, a black head with a yellow snout,
  yellow upper lip and a yellow bar over each eye, and a flattened paddle of
  a tail that drives a slow, graceful lateral undulation. It threads the
  garden low over the sand, pushes its head into the cracks under boulders
  and coral bases (the moray's rock included), rises now and then to hang at
  the surface and breathe, then slides back down. Toward evening and after
  dark it swims to a shore boulder, the cay or a beach, hauls out, crawls up
  (slower and clumsier, a sinuous groove in the wet sand behind it), winds
  itself into a flat coil and lies there a good while before slipping back
  in. It is famously unbothered by divers and does not flee or threaten:
  it carries on, bending its course a little to keep a couple of metres of
  water between you, and ashore it just lifts its head to look
  (`__beach.kraitview()` finds one).
- **Painted spiny lobsters** — one or two den under boulder ledges by the
  coral gardens, crouched against the crevice dark with their long white
  antennae reaching out, sweeping the water and swinging onto your bearing as you
  close in; at night they walk the garden floor picking at the substrate,
  back into the den antennae-last if you press them, and a too-close pass
  earns one fast backwards tail-flip.
- **Dolphins at golden hour** — a pod of four to six bottlenose dolphins
  works the deep water past the reef in the minutes either side of sunrise
  and sunset, and holds station on the sun's own bearing: from the beach the
  sun is going down over, they cross the glitter lane in front of it, lit
  from behind. Each animal rides one analytic loop that pierces the live
  swell — a long low leap, then a deeper glide — with the fluke driving under
  the water and coasting through the air, spray off every entry and a soft
  blowhole chuff carrying in from the lane. Now and then the pod cuts the
  corner to meet the sloop, rides the pressure wave off her bow for half a
  lap and peels away. The whole pod is one draw call.
- **A whale shark, rarely** — once or twice a lunar month, on the island's
  own seeded calendar, nine metres of whale shark rise out of the haze and
  cruise the drop-off past the reef for a few minutes at six to twelve
  metres: checkerboard rows of pale spots and bars over blue-grey, three
  ridges down each flank, the letterbox mouth slowly working as it filters.
  Then it carries on out past the swim limit and is gone. It ignores you
  completely — every other animal in the cove reacts to you somehow, and
  holding course while you swim beside it is the whole point
  (`__beach.whaleshark()` summons one now).
- **Hammerheads at the fence** — on most days, from first light until dusk,
  a school of four to eight scalloped hammerheads circles a slow loop in the
  blue at the foot of the drop-off, just inside the swim fence, the way they
  circle the seamounts of Kimbe Bay. Swim out to the edge and they come to
  you as silhouettes at the limit of the visibility first, each one
  resolving as it comes round toward you (the wide scalloped head swinging
  gently as it scans, the tall dorsal cutting the water, grey-bronze over
  white with dusky tips under the pectorals) and dissolving again as it
  turns away. They are wary: come inside the school's standoff and the whole
  loop slides away from you, and no shark ever passes within a few metres.
  At dusk they slide back out into the deep to hunt
  (`__beach.hammerheads()` summons the school now; `.state()` reads its
  calendar and the bearing it circles on).
- **A cleaning station, and reef mantas most days** — on the drop-off's
  upper wall a lone limestone bommie stands in nine or ten metres of water
  (the model is Gona Bara Bara in Milne Bay): a pinnacle in the reef's own
  language, pink-crusted and algae-filmed, a rubble skirt at its foot and a
  crown of table coral, brains, rosettes, whips, sponges and gorgonians on
  its plateau four to six metres down. A pair of bluestreak cleaner wrasse
  keep it, black stripe down a blue-white body, bobbing their advertising
  dance over the crown (hang still above them and one comes out to inspect
  your hand). Around a seeded hour most days a reef manta comes in from past
  the drop-off feeding as it comes, mouth wide and cephalic lobes unrolled
  into a funnel, the odd barrel roll through the plankton, then banks into
  slow loops round the bommie and settles over the plateau with its mouth
  open and its lobes half curled while the wrasse dart onto its gills, belly
  and mouth. Three to four metres across, charcoal above with alfredi's soft
  pale shoulder patches, white below with dark trailing margins, five gill
  slits a side and a belly of spots that is this animal's own (every manta
  is drawn with its own ID pattern; on rare seeds one is the black morph). On
  some visits a second manta comes in behind and queues, circling wide until
  the station is free. It is unbothered by you: hold still at the surface
  and it passes right over your head (`__beach.manta()` summons one,
  `__beach.manta(2)` a pair, `__beach.mantaview()` puts you in the water
  beside the station). The station is marked on the chart.
- **A dugong, most days** — around a seeded hour, one dugong comes in from
  past the drop-off and settles over the biggest seagrass meadow: 2.5 to 3
  metres of rotund grey-brown sea cow with a whale's notched flukes (not a
  manatee's round paddle), no dorsal fin, short nail-less flippers it walks
  on, tiny eyes, a scarred and creased hide, and a broad bristled muzzle
  bent down onto the grass. It roots slowly along for several minutes,
  flukes barely moving, a small cloud of sand and torn grass puffing off the
  muzzle, and every minute or two it rises to the surface, snorts, and turns
  back down. Crowd it and it does not bolt: it lifts off the meadow and
  drifts away slowly to another patch, and only leaves if you keep pressing
  it (`__beach.dugong()` summons one, `__beach.dugongview()` puts you in the
  water over its meadow).
- **A leatherback, a few times a month** — on a seeded calendar (two to
  four quiet days between visits) a leatherback turtle comes in from past
  the swim fence to eat the moon jellies: a metre and a half of tar-black
  leathery carapace with no scales and no hard shell, seven ridges running
  nose to tail in dotted lines of pink-white spots, a pink blaze on the
  crown, and clawless front flippers spanning close to three metres that
  beat together in slow, powerful, synchronized strokes (it flies; it does
  not paddle). It cruises just under the surface over the shallows, the
  deeply notched W of its upper jaw opens on each bell and the jelly slides
  into the mouth and is gone, and every minute or two it rises, breaks the
  surface with its head up and blows a long loud breath before going down
  for the next. Some days it dives for the deep garden's drift as well. It
  steers round you the way it steers round a coral head and nothing more:
  hold still and the whole span slides past within arm's reach. When it has
  eaten its fill, or emptied the shallows, it heads back out; the drift
  restocks over the next half day (`__beach.leatherback()` summons one,
  `__beach.leatherbackview()` puts you in the water ahead of it).
- **Flying fish** — sprint (`Shift`, or the stick at the rim) along the surface over deep water and a
  handful of them erupt ahead of you: a leap out of the swell, wing-fins
  snapping open, a flat glide of 10-20 m about a metre over the water, the odd
  tail-tap on a crest to buy another few metres, then a nose-down splash back
  in. Every arc is closed-form and measured against the Gerstner surface, so
  the school rides the swell exactly. Then a 45-second silence, because the
  point is that it surprises you. One school, one draw call, none at all
  between bursts. Now and then a school flushes off the sloop's bow as well,
  with nobody out there to watch it: the sloop rounds the island hull-down at
  780 m, well past the swim limit, so that one is the world carrying on
  without you (`__beach.flyingfish('boat')` if you want to go and look).
- **The edge of the cove** — you can snorkel the whole reef, but past it a
  firm current turns you back ("you can't swim any further").
- **Messages in bottles** — every few in-game days a corked glass bottle
  bobs in on the swell, strands on the drift line of a sandy beach and
  glints until you find it. `E` unrolls the note: a weathered, canvas-painted
  page written by *another island* — a real seed, and every line on it is a
  true fact of that island's geography (its mountains, ponds, cliffs, cay,
  even the hour you'd arrive), computed by growing the foreign seed's shape
  off to the side without disturbing the island you're standing on. `Enter`
  (or a tap) sails you there — and the facts are waiting on the sand. The
  same island always receives the same bottles.
- **The island map** — `Tab` (or the map button) unfolds a
  hand-drawn parchment atlas of the island you are standing on, painted on a
  `<canvas>` from the very data the world was grown from. The coastline *is*
  `shoreRadius()`, laid down as a confident ink line with a hatched surf
  fringe outside the sand and the standard comb of hachures inside the sea
  cliffs. The contour lines are marching squares run over the height map
  baked at startup (one every 5 m, an index line every 25 m, thinning out
  where the ground gets too steep to carry them). The muted watercolour
  washes — sand, forest, rock, open meadow, and a paler turquoise over the
  shelf than over the drop-off — are the same biome mask the ground shader
  blends by, so the map and the island can never disagree. The footpath is
  the real trail polyline as a dotted ink path; the fig, the two camps, the
  cairn, the wreck's ribs, the reef (its glyph sized to the garden it
  marks), the deep garden past the drop-off (a dashed shoal ring around
  swaying kelp fronds), the drowned stones near it (a fainter dashed ring
  round three standing stones), the ponds, the cay, the clifftop lookout and the
  trailhead each get a tiny ink glyph on their true world
  position, and anything that would be drawn on top of something else steps
  aside and keeps a hairline back to where it really is. Animals appear only
  where the seed actually fixes a home: the parrots' kapok roost, the flying
  fox camp's almond, the bat
  colony's cliff notch, the robber crab's den and the gecko's boulder. The
  dolphin pod (it works whatever bearing the sun is on), the terns and the
  nesting turtle (she picks her beach on the night) are wanderers, so they
  are not on the map. Then a compass rose, a scale bar in round metres, a
  banner reading `island #2281`, fold creases, paper fibre, age blotches and
  a stained rim. Both the cartouche and the rose are dropped into whichever
  corner has the least coast under them, so nothing important is ever
  covered. **"You are here"** is earned: a map is a survey and a survey is
  taken from the high ground, so the red fix (with your heading) only starts
  appearing once you have stood on the summit — until then the sheet reads
  *no fix yet · stand on the summit and the map will place you*, and a new
  island means a new climb. The renderer is a plain `drawAtlas(canvas, opts)`
  with `aged` (0..1) and `torn` style knobs, ready for a future treasure map
  to reuse the same hand (`__beach.atlasSheet({ aged: 1, torn: true })`).
- **Postcards** — `P` (or the 📷 button) turns whatever you are looking at
  into a real postcard. The frame is re-rendered off the clock at up to 2.5x
  and resolved back down, so the picture comes out cleaner than the screen it
  was taken from, then it is composed on an offscreen canvas: warm deckled
  card stock whose torn edge is a function of the island's own seed, a
  hairline-bordered photograph carrying the warm grade, lifted ink-black
  floor and vignette of a real print, a script *Greetings from island #2281*,
  a stamped caption of the seed, your coordinates, the hour by the sun's own
  elevation and the sky you are standing under, and a little palm in the
  corner. It downloads as `island-2281-postcard.png`, and the seed is printed
  on the card itself, so the island it came from travels with the picture.
  Nothing in it touches a seeded stream: the deckle rolls off its own private
  sub-seed, and the same seed still regrows the identical island.
- **The field journal** — `J` (or the 📓 button) opens a paper notebook of
  every animal you have met: one page per species, forty-three in all, in the
  order a naturalist would walk them (shore, forest, cave, lagoon, reef,
  open water). Seeing an animal writes its page: inside its own distance (a
  dolphin reads from sixty metres, a gecko from nine), inside your view, and
  held for half a second, so a bat flashing behind your head does not count
  and a shape you actually noticed does. A toast says so, and sightings a
  few seconds apart share one line (*4 new pages in the journal*). Each page
  carries a field sketch drawn from the creature's own mesh — the viewer
  registry builds it in a small studio, the renderer paints it once
  offscreen, and a 2D pass turns the render into ink washes, a pen line and
  hatching over the paper — then its name and binomial, three true facts of
  the real animal, and a stamp of the first sighting (island, hour and sky,
  in the postcard's words). The green sea turtle is one page with three tick
  marks: nesting, the hatchling boil, at sea. The contents list every
  habitat with dotted rows for what you have not found, so you know the cave
  still hides two things without knowing what; a page stays marked *new*
  until you have turned to it and closed the book, and the red dot on the
  button stays lit while any mark remains. The record lives in your browser
  and follows you from island to island (the cast is the same on every
  seed). A landscape window gets the two-page spread, a portrait one a
  single page; pages turn with a drag, a swipe, the arrow keys or a click
  on the outer edge, a name in the contents riffles a few blank leaves and
  lands on its entry, and the red ribbon bookmark over the page (or `C`)
  brings you straight back to the contents from anywhere in the book.
- **Seeded worlds** — one master seed grows the shoreline, terrain, surge
  zones, cay bearing, lagoon, big fig, landmarks, palms, scatter and fauna
  homes. Same seed, same island, every time — and the ⟳ / `R` button pins
  each new island's seed in the URL so you can share it.

## Component viewer

Open <http://localhost:5173/components> for a debug gallery of every piece of
the island in isolation, each on a lit stage. Ninety-three entries, filed by
where they live rather than by when they were written:

- **Creatures** — by habitat. The **shore**: crested tern, ghost crab, hermit crab
  (amble / tuck in / moving house, the last one staged between the shell it is
  leaving and the one it is moving into), the gecko on its boulder, and both
  ends of the turtle's night — the adult green sea turtle (crawl / dig / rest ashore,
  swim / spooked / breathe at sea) and a hatchling
  out of the nest. **Forest & interior**: the eclectus pair — emerald cock,
  scarlet hen — flying the same instanced cards the canopy sees, the great
  flying fox (three on a twig: shrouded, fanning, squabbling, or on the wing),
  the coconut crab (patrolling, working a nut, frozen
  still) and butterflies. **In the cave**: the dusk bat (hawking, hanging
  head-down on its claws, or bursting out of the roost), the blind olm
  (holding station, sculling, flaring its gills) and cave crickets, perched
  and then scattering.
  **Lagoon & shallows**: the silverside school, the stingray, the moon jelly.
  **The reef**: all nine reef fish, the bluestreak cleaner wrasse, the giant moray in its den, the red
  lionfish (hover / display / cruise), a trio of bigfin reef squid (hover /
  flicker / jet), the painted
  spiny lobster, a sea cucumber (feeding, resting, or packing itself up) and a
  corner of a spotted garden eel colony (swaying / retreating / gone). **Open water**:
  the shark, the whale shark (cruise / filter feed / dive away), the scalloped
  hammerhead (cruise / turn / scan), the reef manta (cruise / at the station /
  barrel roll, a fresh belly pattern every reroll), the dolphin,
  the leatherback (cruise / feed / breathe) and the flying fish (wings stowed /
  snapping open / locked flat for the glide). Poses on buttons throughout
  (fly / fold / crawl / dig / erupt / scramble / burst / breach / bow ride…).
- **Flora** — **palms** (a coconut palm, a single frond green or dead),
  **strand** (a pandanus on its stilt roots),
  **canopy** (the grandmother fig with her rope swing, kapok, tropical
  almond), **understory** (banana clump, tree fern, big-leaf shrub) and
  **ground cover** (dune grass, pond reeds). Wind is the pose: still air,
  breeze, gale, driven through the same `uWindAmp` the grove sways on (the
  empty swing answers to it too). The fig has a fourth pose, **swinging**: the
  same pendulum the island rides, pumped by an invisible rider, so you can
  watch the weighted seat trace its arc.
- **Beach** — **on the sand**: a kickable coconut (at rest, rolling, afloat),
  a message in a bottle (stranded, afloat, note open — carrying a real note
  from a real seed), a sandcastle whose ruin plays out on the pose button, and
  footprint decals for a walker, a crab and a turtle. **Drift line**: the four
  shell species, a starfish, a drift of pebbles, driftwood, a shore boulder
  and the seaweed wrack the last high tide left. **Castaway camp**: the
  campfire (blazing / squall / after the rain), the hammock slung between two
  palms, the walker's cairn and the wrecked hull dug out of its dune.
- **Coral garden** — **corals**: brain, staghorn in both morphs, table coral,
  sea fan, barrel sponge, lettuce coral, sea whips. **Sea floor**: anemone,
  urchin, sea star, seagrass, strap kelp, reef boulder, a giant clam that
  slams shut on cue, and one of the drowned stone figures (standing,
  leaning, toppled).
- **Landscape** — **the cave**: dripstone and flowstone lifted out of a real
  chamber (at the arch, or deep in — the two ends of the cave's own dark), a
  glowworm colony on its silk (lit up / doused) and the still pool with a drip
  landing in it. Each is grown by regrowing islands until one hands over a
  chamber worth looking at, so the specimen on the bench is literally a piece
  of a cave. Then the freshwater pond in its own basin (calm or in the rain);
  and out on the **horizon** the volcano with its smoke column and night-lit
  crater (five kilometres out, and big enough to look it) under a clear sky,
  in a squall, or on a restless night, where it brings its own dark and works
  the vent the way the island's rare eventful nights do; a sister island, and
  the sloop.
- **Weather** — all eight skies over one scoop of sand and a ring of sea,
  settled or rolling in. The thunderstorm strikes real forked bolts into its
  four-metre sea, drawn by the island's own channel generator, and a ninth
  entry, **clearing sky**, runs the shower passing on a loop with the bow
  coming up behind it (plus a `double bow` pose that holds the secondary and
  Alexander's band still to be read).
- **Audio** — the one group with nothing to look at: every track the island
  synthesizes, on its own. Nine **ambience beds** (both surf beaches, the
  shore lap, wind, palm rustle, the two halves of the rain, the campfire and
  the underwater wash) and ten **one-shots** (fire crackle, tern cry, bat
  chitter, flying fox squabble, eclectus squawk, coconut thock, splash,
  thunder, dolphin chuff, bubble), each with a live spectrum, a level meter, and the filter, swell and
  gain numbers read straight off the running node graph. Here the poses are
  **where you hear it from**: at the waterline or up the dune, under the crown
  or a few steps off, blazing or dying down, drizzle or downpour. The layer
  soloed is the island's own, stood on island #2281 with a stub listener, so a
  track sounds exactly as it does out there.

**Finding things.** The search box at the top of the rail filters all 93
entries as you type, over labels, ids, habitats and aliases: `bird` finds the
tern and the parrot, `crab` the three crabs, `coral` the whole garden, `tree`
the palms and the giants, and `btrfly` still lands on the butterfly. Poses are
searchable too, so `glide` turns up everything that does. Groups collapse (and
stay collapsed) so a long rail stays walkable.

**Keyboard.** `/` focuses search, `↑`/`↓` step through the list, `↵` loads the
highlighted hit, `esc` clears. `1`…`9` pick a pose, `r` rerolls, `t`/`w`/`g`
toggle turntable, wireframe and grid, `n` flips to night, and `?` shows the
sheet.

**Links.** Whatever you are looking at is in the URL — `#tern`, or
`#tern:3fa9c1b2` once a reroll has moved off the default seed — so a reload
comes back to it and a specimen worth arguing about can be pasted to someone
else. The seed is also printed under the triangle count.

Every entry is built by the island's own code, so what you judge here is
what grows out there; the props that hunt for a site (fig, campfire, pond)
bring a patch of real terrain with them, and **reroll** regrows the island
under them. Plus beach and underwater lighting, night mode, turntable,
wireframe, and live triangle/fps stats. (`window.__viewer` offers
`load(id)`, `pose(id)` and `orbit(azimuth, polar, dist)` for scripted
screenshots, `items()` and `search(q)` for the rail's own view of the
catalog, plus `play()`, `stop()` and `track()` for the audio group.)

## Debug console

`window.__beach` exposes helpers in DevTools:

```js
__beach.view('overview')        // aerial | beach | waterline | shells | palm | sun
__beach.teleport(x, z, yaw, pitch)
__beach.info()                  // { calls, tris, fps }
__beach.setTod(0.86)            // time of day: 0.60 afternoon, 0.705 sunset, 0.86 night
__beach.warp(30)                // fast-forward the world clock (30s; a day is 720s)
__beach.speed(4)                // world-speed dial: 1, 2 or 4 (speed() reports)
__beach.tide()                  // { level, rising, amp, kind: spring|middling|neap }
__beach.moon()                  // { phase, name, illum, moonlight, tideAmp, bio, day, ... }
__beach.moon(0)                 // force a new moon (0.5 = full, 0.25 = first quarter)
__beach.moon(null)              // hand the phase back to the world calendar
__beach.rain()                  // summon a squall (rain(false) clears it)
__beach.weather.set('thunder')  // roll any of the eight skies in now
__beach.bolt()                  // strike now: bolt(az) aims it out to sea on a
                                // bearing, bolt('cairn') sends it at the summit
__beach.weather.bolts()         // { live, where, dist, delay, flash, restrikes }
__beach.rainbow(2)              // hang a bow now (2 asks for the secondary)
__beach.weather.bowState()      // { bow, secondary, sunElevDeg, possible, ... }
__beach.reseed()                // regrow a random island (reseed(1234) for a specific one)
__beach.bottle()                // strand the next message bottle now (bottle(4521) for a specific sender)
__beach.note(4521)              // the exact lines island #4521 writes in its notes
__beach.islandFacts(4521)       // any island's true geography, without leaving this one
__beach.sky.meteor(2)           // force a shooting star (at night)
__beach.volcano.state()         // tonight's volcano: restless? which night is next?
__beach.volcano.rumble()        // make tonight restless + pulse now (rumble lands ~15s later)
__beach.volcano.calm()          // settle the mountain back down for tonight
__beach.turtle.visit()          // invite the sea turtle ashore right now
__beach.bats()                  // force the bat colony's roost-burst right now
__beach.foxes()                 // stream the flying fox camp out to feed right now
__beach.foxview()               // stand under the flying fox camp, looking up into the crown
__beach.squidline()             // hang off the squid line (squid.force('jet' | 'flicker') drives it)
__beach.kraitview()             // find a sea krait, in the water or coiled ashore (kraits.force(0, 'haul') sends it up)
__beach.batColony.panic()       // how far up the colony's fright is (0..1)
__beach.cave()                  // the cave's shape: spine, chambers, aven, pool, roost
__beach.caveRoom(x, z)          // the void over a spot: floor, ceiling, headroom, depth
__beach.stand(x, z, feetY)      // the ground you'd stand on there (two of them over a cave)
__beach.caveFits(x, z, feetY)   // could a body be there, or is that rock?
__beach.caveInside()            // how deep in the dark the player is (0 outside)
__beach.caveview('mouth')       // stand at the cave: outside | mouth | deep | aven | roof
__beach.nestview()              // go and watch: her while she is ashore, the nest otherwise
__beach.turtle.nest()           // where her nest is and which dusk it goes off
__beach.turtle.hatch()          // bring the clutch up now (digs a nest if she has none)
__beach.hatchlings.report()     // every nest on the island, and the live boil
__beach.dolphins.visit()        // summon the dolphin pod ('escort' sends it after the sloop)
__beach.podview()               // stand on the beach the pod is working, looking out
__beach.whaleshark()            // summon the rare whale shark up the drop-off (.state() reads its calendar)
__beach.whalesharkview()        // hang in the water ahead of its track (summons one if the lane is empty)
__beach.hammerheads()           // summon the hammerhead school to its loop at the fence (.state() reads its calendar)
__beach.hammerheadview()        // hang at their depth on the shoreward side of the loop (summons them if it is empty)
__beach.dugong()                // summon the dugong onto the biggest seagrass meadow (.state() reads its calendar)
__beach.dugongview()            // float over the meadow it grazes (summons one if it is away)
__beach.leatherback()           // summon the leatherback onto the jelly drift (.state() reads its calendar and the jellies left)
__beach.leatherbackview()       // hang in the water ahead of it (summons one if it is away)
__beach.manta()                 // summon a reef manta to the cleaning station (manta(2) a pair; .state() reads its calendar)
__beach.mantaview()             // hang in the water beside the station (summons one if none is about)
__beach.station.state()         // the cleaning station: where it stands, the wrasse pair and their clients
__beach.hermit.find()           // stand over a hermit crab on the drift line
__beach.hermit.swap()           // wash a roomier shell up beside the nearest one
__beach.hermit.list()           // where they are, what they are doing, shell size
__beach.stampLine()             // lay a test track of footprints into the surge zone
__beach.castle()                // build a sandcastle in front of you (castle(0.4) = half-built)
__beach.castleStates()          // what each live castle looks like { grow, decay, soaks, stage }
__beach.castleSite()            // can you build here? { sand, flat, dry, ok }
__beach.pondside()              // stand on the lagoon bank
__beach.figview()               // face the grandmother fig
__beach.swing()                 // sit on her rope swing (W/S pump, space flies)
__beach.campview('summit')      // stand by a campfire ('beach' is the default)
__beach.crabden()               // stand off the coconut crab in its forest den
__beach.parrotroost()           // stand under the parrots and send them across
__beach.geckorock()             // stand off the gecko's boulder (.gecko.spook())
__beach.monitorden()            // stand off the mangrove monitor (.monitor.spook() / .summon())
__beach.boaview()               // stand off the ground boa on the pond's bank (.groundboa.force('shift' | 'puff' | 'hide'))
__beach.pythonview()            // stand off the ringed python's husk pile in the grove (.python.force('shift' | 'home' | 'test' | 'hide'))
__beach.postcard()              // compose the view into a postcard and download it
__beach.postcard({save:false})  // ...leave it on window.__card instead, no file
__beach.snorkel()               // float at the surface over a coral garden
__beach.dive(2)                 // hang mid-water inside the 3rd coral garden
__beach.eelgarden()             // hang off a garden eel colony, upstream where the eels face
__beach.sculptures()            // hang off the drowned stones, looking down the slope at them
__beach.flyingfish()            // put a school of flying fish up right now
__beach.flyingfish('boat')      // ...off the sloop's bow instead
__beach.atlas()                 // unfold the island map (atlas(false) folds it away);
                                // answers with what the map claims, landmark by
                                // landmark, in world coordinates — walk to one and check
__beach.atlasSheet({aged: 1, torn: true})  // paint a one-off sheet with the treasure-map
                                // knobs and hand back the canvas
__beach.journal.state()         // the field journal: what is found, what is still new
__beach.journal.survey()        // every animal's nearest distance to the eye right now
__beach.journal.unlock('heron') // write a page without walking ('all' fills the book)
__beach.journal.open()          // open the notebook (.close(), .turn(n), .goto('krait'))
__beach.journal.reset()         // clear the record (it lives in localStorage)
__beach.snap()                  // grab the frame to window.__cap (the unfolded map
                                // is composited in, so it catches the atlas too)
```
