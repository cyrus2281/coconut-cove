// The taxonomy behind the /components rail, and the search over it.
//
// An entry knows its own `section` — the habitat it belongs to — and nothing
// about how the rail is drawn. This file owns the rest: which group a section
// hangs under, what order groups and sections come in, what they are called
// on screen, and the search aliases that let you type "bird" and get the tern.
//
// Adding an entry means giving it one of the section keys below. Adding a
// section means one line in GROUPS. Nothing else in the viewer knows the
// taxonomy, so a section that isn't listed here shows up under `elsewhere`
// rather than quietly vanishing off the rail.

import { REGISTRY } from './registry.js';

// ---------------------------------------------------------------- the tree

// Ordered top to bottom the way you'd walk it: down through the forest, over
// the beach, out across the lagoon to the reef and the deep, then the sky
// over all of it and the sound of the lot.
export const GROUPS = [
  {
    id: 'creatures', label: 'creatures', sections: [
      ['shore', 'shore'],
      ['interior', 'forest & interior'],
      ['cave', 'in the cave'],
      ['shallows', 'lagoon & shallows'],
      ['reef', 'the reef'],
      ['openwater', 'open water'],
    ],
  },
  {
    id: 'flora', label: 'flora', sections: [
      ['palms', 'palms'],
      ['strand', 'strand'],
      ['canopy', 'canopy'],
      ['understory', 'understory'],
      ['groundcover', 'ground cover'],
    ],
  },
  {
    id: 'beach', label: 'beach', sections: [
      ['sand', 'on the sand'],
      ['driftline', 'drift line'],
      ['camp', 'castaway camp'],
    ],
  },
  {
    id: 'reefscape', label: 'coral garden', sections: [
      ['corals', 'corals'],
      ['seafloor', 'sea floor'],
    ],
  },
  {
    id: 'landscape', label: 'landscape', sections: [
      ['cavescape', 'the cave'],
      ['inland', 'inland water'],
      ['horizon', 'horizon'],
    ],
  },
  { id: 'weather', label: 'weather', sections: [['weather', null]] },
  {
    id: 'audio', label: 'audio', sections: [
      ['beds', 'ambience beds'],
      ['shots', 'one-shots'],
    ],
  },
];

// ---------------------------------------------------------------- aliases
//
// What you'd type when you don't remember what the island calls a thing.
// Written the readable way round — one tag, the entries that answer to it —
// and inverted below. A tag is matched whole, so `bird` finds the tern and
// the parrot without `blackbird` having to exist.
const ALIASES = {
  bird: ['tern', 'parrot', 'heron'],
  egret: ['heron'],
  wader: ['heron'],
  shorebird: ['heron'],
  seabird: ['tern'],
  eclectus: ['parrot'],
  cave: ['bat', 'olm', 'cricket', 'dripstone', 'glowworms', 'cavepool'],
  dark: ['bat', 'olm', 'cricket', 'glowworms'],
  amphibian: ['olm', 'treefrog', 'marshfrog', 'chubbyfrog'],
  frog: ['treefrog', 'marshfrog', 'chubbyfrog', 'aud-croak'],
  toad: ['chubbyfrog'],
  pond: ['treefrog', 'marshfrog', 'chubbyfrog', 'groundboa', 'reeds', 'aud-croak'],
  crab: ['crab', 'hermit', 'coconutcrab'],
  crustacean: ['crab', 'hermit', 'coconutcrab'],
  fish: [
    'shorefish', 'sergeant', 'fusilier', 'blueTang', 'yellowTang',
    'butterflyfish', 'angelfish', 'parrotfish', 'clownfish', 'moorishIdol',
    'eel', 'shark', 'ray', 'flyingfish', 'lionfish', 'gardenEel', 'hammerhead', 'cleanerWrasse', 'manta',
  ],
  shark: ['shark', 'whaleshark', 'hammerhead'],
  sphyrna: ['hammerhead'],
  seamount: ['hammerhead'],
  zanclus: ['moorishIdol'],
  wrasse: ['cleanerWrasse'],
  cleaner: ['cleanerWrasse', 'bommie'],
  labroides: ['cleanerWrasse'],
  station: ['bommie', 'cleanerWrasse', 'manta'],
  bommie: ['bommie'],
  pinnacle: ['bommie'],
  manta: ['manta'],
  mobula: ['manta'],
  devilray: ['manta'],
  ray: ['ray', 'manta'],
  pennant: ['moorishIdol'],
  venomous: ['lionfish', 'reef-urchin', 'krait'],
  scorpionfish: ['lionfish'],
  mollusc: ['octopus', 'squid', 'clam'],
  cephalopod: ['octopus', 'squid'],
  cuttlefish: ['squid'],
  camouflage: ['octopus'],
  ink: ['octopus', 'squid'],
  reptile: ['gecko', 'monitor', 'turtleNester', 'hatchling', 'krait', 'leatherback', 'groundboa', 'python'],
  snake: ['krait', 'groundboa', 'python'],
  boa: ['groundboa'],
  candoia: ['groundboa'],
  constrictor: ['groundboa', 'python'],
  python: ['python'],
  bothrochilus: ['python'],
  ringed: ['python'],
  iridescent: ['python'],
  husk: ['python', 'coconut'],
  ambush: ['groundboa'],
  seasnake: ['krait'],
  laticauda: ['krait'],
  amphibious: ['krait', 'turtleNester'],
  turtle: ['turtleNester', 'hatchling', 'leatherback'],
  green: ['turtleNester', 'hatchling'],
  chelonia: ['turtleNester', 'hatchling'],
  dermochelys: ['leatherback'],
  luth: ['leatherback'],
  'jelly eater': ['leatherback'],
  lizard: ['gecko', 'monitor'],
  goanna: ['monitor'],
  varanus: ['monitor'],
  mammal: ['bat', 'dolphin', 'flyingfox', 'dugong'],
  seacow: ['dugong'],
  sirenian: ['dugong'],
  manatee: ['dugong'],
  seagrass: ['reef-grass', 'dugong'],
  bat: ['bat', 'flyingfox'],
  fruitbat: ['flyingfox'],
  megabat: ['flyingfox'],
  pteropus: ['flyingfox'],
  insect: ['butterfly', 'cricket'],
  jellyfish: ['jelly'],
  tree: ['palm', 'frond', 'fig', 'kapok', 'almond', 'banana', 'fern', 'pandanus'],
  'screw pine': ['pandanus'],
  beach: ['pandanus', 'duneGrass'],
  plant: [
    'kapok', 'almond', 'banana', 'fern', 'bigleaf', 'pandanus',
    'duneGrass', 'reeds', 'seaweed', 'reef-grass',
  ],
  grass: ['duneGrass', 'reeds', 'reef-grass'],
  leaf: ['frond', 'bigleaf'],
  coral: [
    'reef-brain', 'reef-stagA', 'reef-stagB', 'reef-table', 'reef-fan',
    'reef-sponge', 'reef-anemone', 'reef-urchin', 'reef-star', 'reef-rock',
  ],
  shell: ['shells', 'hermit', 'clam'],
  rock: ['boulder', 'pebbles', 'cairn', 'reef-rock', 'gecko', 'sculpture'],
  stone: ['sculpture', 'cairn', 'boulder'],
  statue: ['sculpture'],
  ruin: ['sculpture', 'wreck'],
  sunken: ['sculpture'],
  boat: ['sailboat', 'wreck'],
  ship: ['sailboat', 'wreck'],
  fire: ['campfire', 'aud-fire', 'aud-crackle'],
  nut: ['coconut', 'coconutcrab', 'python', 'aud-thock'],
  swing: ['fig'],
  rain: ['wx-drizzle', 'wx-squall', 'wx-sunshower', 'aud-rain-hi', 'aud-rain-lo', 'chubbyfrog'],
  storm: ['wx-squall', 'wx-thunder', 'aud-thunder'],
  rainbow: ['wx-clearing', 'wx-sunshower'],
  cloud: ['wx-overcast', 'wx-mist', 'wx-squall', 'wx-thunder'],
  sky: ['weather'],           // a section key: tags the whole section
  sound: ['beds', 'shots'],
  sfx: ['shots'],
  surf: ['aud-surf-a', 'aud-surf-b', 'aud-lap'],
  wave: ['aud-surf-a', 'aud-surf-b', 'aud-lap'],
};

// id (or section key) -> [tag, …]
const TAGS = {};
for (const [tag, members] of Object.entries(ALIASES)) {
  for (const m of members) (TAGS[m] ??= []).push(tag);
}

// ---------------------------------------------------------------- the index
//
// One flat, ordered list of everything on the rail, each entry carrying the
// group and section it landed in plus the haystack search reads. Order here
// is the order the rail shows and the order ↑/↓ steps through.

const SECTION_OF = new Map();   // section key -> { group, label }
for (const g of GROUPS) {
  for (const [key, label] of g.sections) SECTION_OF.set(key, { group: g, label });
}

function haystack(entry, place) {
  const parts = [
    entry.label, entry.id, place.sectionLabel ?? '', place.group.label,
    ...(TAGS[entry.id] ?? []),
    ...(TAGS[entry.section] ?? []),
    ...(entry.anims ?? []).map((a) => a.label),
  ];
  return parts.join(' ').toLowerCase();
}

function buildIndex() {
  const order = new Map();      // section key -> rank
  let rank = 0;
  for (const g of GROUPS) for (const [key] of g.sections) order.set(key, rank++);

  // an entry whose section nobody claimed still has to be reachable
  const orphans = new Set();
  for (const e of REGISTRY) if (!SECTION_OF.has(e.section)) orphans.add(e.section);
  if (orphans.size) {
    const g = { id: 'elsewhere', label: 'elsewhere', sections: [] };
    for (const key of orphans) {
      g.sections.push([key, key]);
      SECTION_OF.set(key, { group: g, label: key });
      order.set(key, rank++);
    }
    GROUPS.push(g);
    console.warn('[components] unfiled sections:', [...orphans].join(', '));
  }

  // stable sort by section rank: within a section the source order stands
  const items = REGISTRY.map((entry, i) => {
    const place = SECTION_OF.get(entry.section);
    return {
      entry,
      group: place.group,
      section: entry.section,
      sectionLabel: place.label,
      i,
    };
  });
  items.sort((a, b) =>
    (order.get(a.section) - order.get(b.section)) || (a.i - b.i));
  items.forEach((it, rank) => { it.rank = rank; it.hay = haystack(it.entry, it); });
  return items;
}

export const ITEMS = buildIndex();
export const BY_ID = new Map(ITEMS.map((it) => [it.entry.id, it]));

// The tree the rail draws when nothing is being searched: groups in GROUPS
// order, each holding only the sections that actually have entries.
export const TREE = GROUPS.map((g) => {
  const sections = g.sections
    .map(([key, label]) => ({
      key, label, items: ITEMS.filter((it) => it.section === key),
    }))
    .filter((s) => s.items.length);
  return { ...g, sections, count: sections.reduce((n, s) => n + s.items.length, 0) };
}).filter((g) => g.count);

// ---------------------------------------------------------------- search
//
// Typing has to land on the right thing before you finish the word, so a term
// scores against the label first (a whole-word hit beats one buried mid word),
// then against everything else the entry answers to — its tags, its habitat,
// its poses — and only then falls back to an abbreviation of the label. Every
// term in a multi-word query has to hit something.

// Do `term`'s letters appear in order in `hay`, close enough together to be an
// abbreviation rather than a coincidence? Spread over a whole string, four
// letters match almost anything (c,r,a,b is in "reef-brain corals"), so the
// span is capped at roughly twice the term. This is what lands "btrfly" on the
// butterfly and "hmck" on the hammock.
function abbreviates(hay, term) {
  if (term.length < 3) return false;
  const from = hay.indexOf(term[0]);
  if (from < 0) return false;
  let i = from;
  for (const ch of term) {
    i = hay.indexOf(ch, i) + 1;
    if (i === 0) return false;
  }
  return i - from <= term.length * 2 + 1;
}

const escape = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function scoreTerm(it, term) {
  const label = it.entry.label.toLowerCase();
  if (label === term) return 100;
  if (label.startsWith(term)) return 80;
  // a word inside the label: "crab" in "ghost crab", "tang" in "blue tang"
  if (new RegExp('(^|[^a-z0-9])' + escape(term)).test(label)) return 64;
  if (label.includes(term)) return 40;
  // a whole word of the haystack — a tag, a section, a pose. Matched whole so
  // that "bird" finds the tern without "drift line" answering to "rift"
  if (new RegExp('(^|[^a-z0-9])' + escape(term)).test(it.hay)) return 24;
  if (abbreviates(label, term)) return 12;
  return 0;
}

// [{ item, score }, …], best first. An empty query returns everything, in
// rail order, so callers can treat search as the only path to the list.
export function search(query) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return ITEMS.map((item) => ({ item, score: 0 }));
  const hits = [];
  for (const item of ITEMS) {
    let total = 0;
    for (const term of terms) {
      const s = scoreTerm(item, term);
      if (!s) { total = 0; break; }
      total += s;
    }
    if (total) hits.push({ item, score: total });
  }
  // ties keep rail order, so a search never shuffles siblings around
  hits.sort((a, b) => (b.score - a.score) || (a.item.rank - b.item.rank));
  return hits;
}
