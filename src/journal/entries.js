// The field journal's pages: every animal the island grows, in the order a
// naturalist would walk them (the /components rail's habitats: down the
// shore, into the forest, the cave, out over the lagoon to the reef and the
// open sea). One page per SPECIES, which is why the green turtle is one page
// with three tick marks rather than the three registry entries it is built
// from: the beach nester, the hatchling boil and the swimmer at sea are one
// animal at three ages.
//
// `spots` are the registry ids the spotter (spots.js) knows how to find on
// the live island, each with the distance inside which it counts as seen:
// big things and sky things read from far off, a gecko has to be walked up
// to. The radii are generous on purpose (a crab from a dozen metres, a reef
// fish from fourteen): the dwell and the view cone already ask you to have
// looked, and a journal that makes you stand on the animal is a chore. The
// fish radii sit above the spotter's GLARE limit, so from the surface the
// shallows still ask for a closer look than a dive does. `portrait` is the
// registry entry the sketch is drawn from.
//
// Every fact here was checked against the real animal, and every animal is a
// native of the seas off New Guinea except the four the island keeps on
// purpose (CLAUDE.md, Setting), whose pages say so. Voice: lowercase, plain
// words, interpuncts, never an em dash.

export const HABITATS = [
  ['shore', 'the shore'],
  ['interior', 'forest & interior'],
  ['cave', 'in the cave'],
  ['shallows', 'lagoon & shallows'],
  ['reef', 'the reef'],
  ['openwater', 'open water'],
];

const one = (id, r) => [{ id, r }];

export const PAGES = [
  // ---------------------------------------------------------------- shore
  {
    id: 'tern', name: 'crested tern', latin: 'Thalasseus bergii', habitat: 'shore',
    portrait: 'tern', spots: one('tern', 45),
    facts: [
      'the shaggy black crest lifts when it is excited and lies flat when it is calm',
      'it plunge-dives for small fish from a few metres up and swallows them on the wing',
      'it nests in tight colonies on sand cays, thousands of pairs a wingspan apart',
    ],
  },
  {
    id: 'heron', name: 'Pacific reef heron', latin: 'Egretta sacra', habitat: 'shore',
    portrait: 'heron', spots: one('heron', 26),
    facts: [
      'it comes in two colours, slate grey or pure white, and both morphs nest together',
      'it hunts the reef flat on a falling tide, crouched low on notably short legs',
      'it will stand motionless for minutes, then strike faster than the eye follows',
    ],
  },
  {
    id: 'crab', name: 'ghost crab', latin: 'Ocypode ceratophthalma', habitat: 'shore',
    portrait: 'crab', spots: one('crab', 12),
    facts: [
      'the horn-eyed ghost crab: each eyestalk carries a spike above the eye',
      'it runs sideways at two metres a second, among the fastest crabs on land',
      'a ridge on the big claw rasps out a call at night, and it hears with its legs',
    ],
  },
  {
    id: 'hermit', name: 'land hermit crab', latin: 'Coenobita', habitat: 'shore',
    portrait: 'hermit', spots: one('hermit', 9),
    facts: [
      'its soft coiled abdomen has no armour of its own, so it borrows an empty shell',
      'hermits queue up by size for a vacant shell and swap down the line all at once',
      'it breathes air, but must walk back to the sea to release its young',
    ],
  },
  {
    id: 'gecko', name: 'gecko', latin: 'Gekkonidae', habitat: 'shore',
    portrait: 'gecko', spots: one('gecko', 9),
    facts: [
      'toe pads of microscopic hairs let it cling to bare rock and hang from glass',
      'it has no eyelids: it licks its eyes clean with its tongue',
      'the tail drops off when grabbed and grows back, usually a little shorter',
    ],
  },
  {
    id: 'monitor', name: 'mangrove monitor', latin: 'Varanus indicus', habitat: 'shore',
    portrait: 'monitor', spots: one('monitor', 22),
    facts: [
      'a beachcombing lizard over a metre long, at home in mangroves and along the shore',
      'it swims well and forages in the sea for crabs, fish, eggs and carrion',
      'its forked tongue tastes the air the way a snake’s does',
    ],
  },
  {
    id: 'turtle', name: 'green sea turtle', latin: 'Chelonia mydas', habitat: 'shore',
    portrait: 'turtleNester',
    // spot ids are the spotter's keys (spots.js) and the keys the record is
    // saved under, so 'seaTurtle' stays although the viewer entry of that
    // name was folded into the adult's
    spots: [
      { id: 'turtleNester', r: 18, label: 'nesting on the beach' },
      { id: 'hatchling', r: 11, label: 'a hatchling boil' },
      { id: 'seaTurtle', r: 20, label: 'cruising the lagoon' },
    ],
    facts: [
      'named for the green fat under its shell, coloured by a lifetime of seagrass',
      'a female hauls out at night to dig her nest on the beach where she herself hatched',
      'the hatchlings boil out of the sand together after dark and run for the surf',
    ],
  },

  // ------------------------------------------------------------- interior
  {
    id: 'parrot', name: 'eclectus parrot', latin: 'Eclectus roratus', habitat: 'interior',
    portrait: 'parrot', spots: one('parrot', 24),
    facts: [
      'the cock is emerald green and the hen scarlet: they were once thought two species',
      'a hen holds a nest hollow high in a kapok and barely leaves it for the season',
      'it eats fruit, nuts and blossom, and its squawk carries across the canopy',
    ],
  },
  {
    id: 'flyingfox', name: 'great flying fox', latin: 'Pteropus neohibernicus', habitat: 'interior',
    portrait: 'flyingfox', spots: one('flyingfox', 26),
    facts: [
      'a wingspan approaching two metres, among the largest bats alive',
      'the camp hangs in the trees by day, chattering and squabbling, and flies at dusk',
      'it lives on fruit and nectar, and carries the seeds of the forest it feeds in',
    ],
  },
  {
    id: 'coconutcrab', name: 'coconut crab', latin: 'Birgus latro', habitat: 'interior',
    portrait: 'coconutcrab', spots: one('coconutcrab', 14),
    facts: [
      'the largest land arthropod: a metre across the legs and up to four kilograms',
      'its claws can crack a coconut, and it climbs the palm to cut them down',
      'it drowns in the sea as an adult, though its larvae start their lives there',
    ],
  },
  {
    id: 'butterfly', name: 'butterfly', latin: 'Lepidoptera', habitat: 'interior',
    portrait: 'butterfly', spots: one('butterfly', 12),
    facts: [
      'the colours are thousands of tiny scales that rub off like dust',
      'it tastes with its feet and drinks nectar through a coiled straw of a tongue',
      'it needs the sun: too cold, and the wing muscles will not fly',
    ],
  },
  {
    id: 'treefrog', name: 'white-lipped tree frog', latin: 'Litoria infrafrenata', habitat: 'interior',
    // the plate frames the frog; its reed is drawn but runs off the page
    portrait: 'treefrog', plateSkip: ['perch'], spots: one('treefrog', 10),
    facts: [
      'the largest tree frog in the world, up to fourteen centimetres long',
      'the white stripe along the lower lip is what names it',
      'its call is a loud bark, and it can shift from bright green to brown',
    ],
  },
  {
    id: 'marshfrog', name: 'crab-eating frog', latin: 'Fejervarya cancrivora', habitat: 'interior',
    portrait: 'marshfrog', spots: one('marshfrog', 10),
    facts: [
      'one of the very few frogs that can live in brackish water, right down to the tide line',
      'it eats crabs and other shore prey, and its tadpoles tolerate the salt too',
      'its blood carries extra urea to match the salt of the water around it',
    ],
  },
  {
    id: 'chubbyfrog', name: 'banded bullfrog', latin: 'Kaloula pulchra', habitat: 'interior',
    portrait: 'chubbyfrog', spots: one('chubbyfrog', 10),
    facts: [
      'a round balloon of a frog that puffs itself up when threatened',
      'it bellows after rain like a distant cow, and breeds in puddles that appear overnight',
      'handled, it oozes a glue that sticks to whatever picked it up',
    ],
  },
  {
    id: 'groundboa', name: 'New Guinea ground boa', latin: 'Candoia aspera', habitat: 'interior',
    // the plate frames the snake; the leaves it lies in run off the page
    portrait: 'groundboa', plateSkip: ['litter'], spots: one('groundboa', 8),
    facts: [
      'a boa built like a viper: well under a metre, thick as a wrist, a broad flat head and slit pupils',
      'it lies coiled in the leaf litter at the water\'s edge and lets frogs and lizards come to it',
      'harmless and slow: pressed, it freezes, swells and hisses · its young are born live, not hatched',
    ],
  },
  {
    id: 'python', name: 'Bismarck ringed python', latin: 'Bothrochilus boa', habitat: 'interior',
    // the plate frames the snake; the husk pile it lies in runs off the page
    portrait: 'python', plateSkip: ['huskpile'], spots: one('python', 9),
    facts: [
      'a slender python of New Britain and New Ireland, up to two metres, glossy black with a rainbow sheen',
      'the young are a different animal: bright orange ringed in black, darkening with every shed',
      'a snake of coconut plantations, so often found in piles of husks that the guides say so · harmless, it never strikes',
    ],
  },

  // ----------------------------------------------------------------- cave
  {
    id: 'bat', name: 'dusk bat', latin: 'an insect-eating microbat', habitat: 'cave',
    portrait: 'bat', spots: one('bat', 18),
    facts: [
      'it hunts by echolocation, calling faster and faster as it closes on a moth',
      'the colony hangs from the low ceiling by day and streams out of the cave at dusk',
      'a small bat can eat half its own weight in insects in a single night',
    ],
  },
  {
    id: 'olm', name: 'olm', latin: 'Proteus anguinus', habitat: 'cave',
    portrait: 'olm', spots: one('olm', 8),
    facts: [
      'a blind cave salamander that never grows up: it keeps its gills all its life',
      'it can live beyond a century and go years between meals',
      'the real animal lives in the caves of the Dinaric Alps, a very long way from here',
    ],
  },
  {
    id: 'cricket', name: 'cave cricket', latin: 'Rhaphidophoridae', habitat: 'cave',
    portrait: 'cricket', spots: one('cricket', 7),
    facts: [
      'not a true cricket: a wingless cousin with a humped back and enormous antennae',
      'it cannot chirp; it feels its way through the dark with legs and feelers',
      'the colony sits still on the damp rock until something big comes past',
    ],
  },

  // ------------------------------------------------------------- shallows
  {
    id: 'shorefish', name: 'silverside', latin: 'Atherinidae', habitat: 'shallows',
    portrait: 'shorefish', spots: one('shorefish', 14),
    facts: [
      'a small chrome-flanked schooler that turns as one flashing shape',
      'the silver stripe is a mirror that hides the fish against the light',
      'it picks plankton from the surface, and everything bigger picks on it',
    ],
  },
  {
    id: 'ray', name: 'bluespotted ribbontail ray', latin: 'Taeniura lymma', habitat: 'shallows',
    portrait: 'ray', spots: one('ray', 16),
    facts: [
      'the electric-blue spots warn of venomous spines on the tail',
      'it hides under coral ledges at low tide and rides the flood onto the sand flats to hunt',
      'it finds worms and crabs under the sand with electric sense, and digs them out with its disc',
    ],
  },
  {
    id: 'jelly', name: 'moon jelly', latin: 'Aurelia aurita', habitat: 'shallows',
    portrait: 'jelly', spots: one('jelly', 14),
    facts: [
      'the four horseshoes seen through the bell are its stomach and gonads',
      'it pulses, but mostly drifts: the sting is too weak to trouble a person',
      'it is ninety-five percent water, with no brain, heart or blood',
    ],
  },
  {
    id: 'dugong', name: 'dugong', latin: 'Dugong dugon', habitat: 'shallows',
    portrait: 'dugong', spots: one('dugong', 26),
    facts: [
      'a grazer: it lives on seagrass and nothing else, leaving feeding trails through the meadow',
      'it surfaces to breathe every few minutes, with a snort you can hear from the beach',
      'a relative of the elephant, not of the seal or the dolphin',
    ],
  },

  // ----------------------------------------------------------------- reef
  {
    id: 'sergeant', name: 'sergeant major', latin: 'Abudefduf vaigiensis', habitat: 'reef',
    portrait: 'sergeant', spots: one('sergeant', 14),
    facts: [
      'five black bars like a sergeant’s stripes give it its name',
      'a male turns dark blue to guard a purple patch of eggs on the rock',
      'it schools over the reef in hundreds, picking plankton out of the current',
    ],
  },
  {
    id: 'fusilier', name: 'fusilier', latin: 'Caesionidae', habitat: 'reef',
    portrait: 'fusilier', spots: one('fusilier', 16),
    facts: [
      'a fast open-water schooler that sweeps the reef edge for plankton',
      'a school flashes silver as it turns, a ball that parts around anything swimming in',
      'by night it sleeps in the coral, and its colours fade towards red',
    ],
  },
  {
    id: 'blueTang', name: 'blue tang', latin: 'Paracanthurus hepatus', habitat: 'reef',
    portrait: 'blueTang', spots: one('blueTang', 14),
    facts: [
      'the black painter’s-palette mark on royal blue is unlike any other reef fish',
      'the tail carries a sharp spine that folds out like a surgeon’s blade',
      'the young shelter among the branches of staghorn coral',
    ],
  },
  {
    id: 'yellowTang', name: 'yellow tang', latin: 'Zebrasoma flavescens', habitat: 'reef',
    portrait: 'yellowTang', spots: one('yellowTang', 14),
    facts: [
      'a lemon-yellow surgeonfish that grazes algae off the coral all day long',
      'it dulls at night, and a white stripe appears along the flank',
      'it belongs to Hawaii and the mid-Pacific: a guest in these waters',
    ],
  },
  {
    id: 'butterflyfish', name: 'butterflyfish', latin: 'Chaetodon', habitat: 'reef',
    portrait: 'butterflyfish', spots: one('butterflyfish', 14),
    facts: [
      'a false eyespot near the tail and a bar across the real eye spoil a predator’s aim',
      'butterflyfish pair for life, and a pair patrols one patch of reef',
      'fine teeth in a tiny mouth pick coral polyps and worms out of the rock',
    ],
  },
  {
    id: 'angelfish', name: 'emperor angelfish', latin: 'Pomacanthus imperator', habitat: 'reef',
    portrait: 'angelfish', spots: one('angelfish', 14),
    facts: [
      'the young are dark blue with white rings, and look nothing like the adult',
      'the adult wears yellow and blue stripes and a black mask over the eyes',
      'startled, it grunts loudly enough for a diver to hear',
    ],
  },
  {
    id: 'parrotfish', name: 'parrotfish', latin: 'Scarus', habitat: 'reef',
    portrait: 'parrotfish', spots: one('parrotfish', 14),
    facts: [
      'its teeth are fused into a beak that scrapes algae off the rock',
      'it grinds coral rock into sand: a big one makes a hundred kilograms a year',
      'at night it sleeps wrapped in a cocoon of its own mucus',
    ],
  },
  {
    id: 'clownfish', name: 'clownfish', latin: 'Amphiprion', habitat: 'reef',
    portrait: 'clownfish', spots: one('clownfish', 13),
    facts: [
      'it lives inside an anemone whose stings never touch it, coated in matching mucus',
      'the biggest fish in the anemone is the female; if she dies, the top male becomes one',
      'it never strays more than a body length or two from home',
    ],
  },
  {
    id: 'moorishIdol', name: 'Moorish idol', latin: 'Zanclus cornutus', habitat: 'reef',
    portrait: 'moorishIdol', spots: one('moorishIdol', 14),
    facts: [
      'the long white pennant of the dorsal fin trails out past the tail',
      'it travels in pairs and threes, never a proper school',
      'the name is said to come from Moorish sailors, who held it lucky and returned it to the sea',
    ],
  },
  {
    id: 'cleanerWrasse', name: 'bluestreak cleaner wrasse', latin: 'Labroides dimidiatus', habitat: 'reef',
    portrait: 'cleanerWrasse', spots: one('cleanerWrasse', 10),
    facts: [
      'it eats the parasites and dead skin off bigger fish, which queue at its station to be cleaned',
      'it advertises with a bobbing dance, and a client that wants cleaning hangs still with its mouth and gills open',
      'a predator that could swallow it whole lets it swim inside its mouth instead',
    ],
  },
  {
    id: 'eel', name: 'giant moray', latin: 'Gymnothorax javanicus', habitat: 'reef',
    portrait: 'eel', spots: one('eel', 13),
    facts: [
      'the heaviest moray there is: three metres long and as thick as a leg',
      'a second set of jaws in the throat reaches forward to pull prey down',
      'it opens and shuts its mouth to breathe, not to threaten',
    ],
  },
  {
    id: 'krait', name: 'banded sea krait', latin: 'Laticauda colubrina', habitat: 'reef',
    portrait: 'krait', spots: one('krait', 14),
    facts: [
      'a sea snake that still comes ashore: it rests, digests and lays its eggs on land',
      'the paddle tail swims it down to hunt eels in the coral, one breath lasting an hour',
      'its venom is potent and it almost never bites: a placid animal, best left alone',
    ],
  },
  {
    id: 'octopus', name: 'reef octopus', latin: 'Octopus cyanea', habitat: 'reef',
    portrait: 'octopus', spots: one('octopus', 12),
    facts: [
      'it changes colour and skin texture in a blink to match whatever it sits on',
      'it hunts by daylight, rare for an octopus, flushing prey from the coral with its arms',
      'three hearts, blue blood, and a share of the brain in every arm',
    ],
  },
  {
    id: 'squid', name: 'bigfin reef squid', latin: 'Sepioteuthis lessoniana', habitat: 'reef',
    portrait: 'squid', spots: one('squid', 15),
    facts: [
      'fins run the whole length of the body, so it is often taken for a cuttlefish',
      'it flickers colour across its skin to signal, to hunt and to hide',
      'it lives barely a year, growing from egg to adult in a few months',
    ],
  },
  {
    id: 'lionfish', name: 'red lionfish', latin: 'Pterois volitans', habitat: 'reef',
    portrait: 'lionfish', spots: one('lionfish', 13),
    facts: [
      'the fan of spines is venomous: a sting hurts for days but is rarely fatal',
      'it herds small fish into a corner with its fins, then swallows them whole',
      'native here, and a plague in the Atlantic since aquarium releases in the 1980s',
    ],
  },
  {
    id: 'lobster', name: 'painted spiny lobster', latin: 'Panulirus versicolor', habitat: 'reef',
    portrait: 'lobster', spots: one('lobster', 12),
    facts: [
      'no big claws: its defence is the spiny shell and a fast backward flick',
      'it backs into a den by day and comes out over the sand to hunt at night',
      'the long antennae rasp against the head to make a squeal that startles a predator',
    ],
  },
  {
    id: 'seacucumber', name: 'sea cucumber', latin: 'Holothuria', habitat: 'reef',
    portrait: 'seacucumber', spots: one('seacucumber', 10),
    facts: [
      'it swallows sand, digests the film of life on it, and passes the grains out clean',
      'threatened, it ejects sticky threads or its whole gut, and grows them back',
      'a reef flat carries hundreds, quietly turning over the sand between them',
    ],
  },
  {
    id: 'gardenEel', name: 'spotted garden eel', latin: 'Heteroconger hassi', habitat: 'reef',
    portrait: 'gardenEel', spots: one('gardenEel', 14),
    facts: [
      'a colony lives tail-down in the sand, swaying in the current like a meadow',
      'it sinks tail-first into its burrow when a diver comes too close',
      'it faces into the current and picks off the plankton drifting past',
    ],
  },

  // ------------------------------------------------------------ open water
  {
    id: 'shark', name: 'blacktip reef shark', latin: 'Carcharhinus melanopterus', habitat: 'openwater',
    portrait: 'shark', spots: one('shark', 24),
    facts: [
      'the black fin tips show above the water when it hunts the flats',
      'it patrols the reef edge and the lagoon and rarely strays into open water',
      'shy of swimmers, and one of the commonest sharks on Indo-Pacific reefs',
    ],
  },
  {
    id: 'whaleshark', name: 'whale shark', latin: 'Rhincodon typus', habitat: 'openwater',
    portrait: 'whaleshark', spots: one('whaleshark', 45),
    facts: [
      'the largest fish alive: well past twelve metres and many tonnes',
      'a filter feeder that sieves plankton and small fish through a mouth a metre wide',
      'the pattern of spots on its back is unique, and names each animal to the people who count them',
    ],
  },
  {
    id: 'leatherback', name: 'leatherback turtle', latin: 'Dermochelys coriacea', habitat: 'openwater',
    portrait: 'leatherback', spots: one('leatherback', 40),
    facts: [
      'the largest turtle alive, and the only one without a hard shell: a leathery black hide over seven ridges',
      'it lives on jellyfish, diving past a kilometre for them, and the pink patch on its crown names each animal',
      'the Huon coast is the western Pacific’s second-largest rookery, and they nest on islands in Kimbe Bay itself',
    ],
  },
  {
    id: 'hammerhead', name: 'scalloped hammerhead', latin: 'Sphyrna lewini', habitat: 'openwater',
    portrait: 'hammerhead', spots: one('hammerhead', 40),
    facts: [
      'the notch in the middle of the hammer, with a smaller one either side, is the scallop that names it',
      'its eyes sit on the tips of the head, so a swing of the head sweeps the whole water ahead of it',
      'by day the schools circle seamounts and drop-offs · at dusk they scatter into deep water to hunt',
    ],
  },
  {
    id: 'manta', name: 'reef manta', latin: 'Mobula alfredi', habitat: 'openwater',
    portrait: 'manta', spots: one('manta', 40),
    facts: [
      'a disc three to four metres across, and a short whip tail with no sting in it',
      'the pattern of spots on its belly is unique: researchers photograph every animal from below to tell them apart',
      'it hangs over a cleaning station with its mouth open while cleaner wrasse pick its gills; feeding, its head lobes unroll into a funnel',
    ],
  },
  {
    id: 'dolphin', name: 'bottlenose dolphin', latin: 'Tursiops aduncus', habitat: 'openwater',
    portrait: 'dolphin', spots: one('dolphin', 60),
    facts: [
      'it hunts with sonar: clicks bounce off a fish and come back as a picture',
      'each dolphin has a signature whistle, its name among the pod',
      'it sleeps with half the brain at a time, one eye open',
    ],
  },
  {
    id: 'flyingfish', name: 'flying fish', latin: 'Exocoetidae', habitat: 'openwater',
    portrait: 'flyingfish', spots: one('flyingfish', 30),
    facts: [
      'it beats its tail to launch, then glides on wing-like fins for fifty metres or more',
      'it flies to escape the predators below, and lands among the ones above',
      'a long glide can last forty seconds and touch seventy kilometres an hour',
    ],
  },
];

// ---------------------------------------------------------------- lookups
export const PAGE_BY_ID = new Map(PAGES.map((p) => [p.id, p]));

// registry spot id → the page it unlocks
export const PAGE_OF_SPOT = new Map();
for (const p of PAGES) for (const s of p.spots) PAGE_OF_SPOT.set(s.id, p);

// the pages of one habitat, in journal order
export function pagesIn(habitat) {
  return PAGES.filter((p) => p.habitat === habitat);
}
